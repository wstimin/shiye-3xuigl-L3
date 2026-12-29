import { randomInt, randomUUID } from 'node:crypto';
import type { registrationSchema, userCredentialsSchema } from '@shiye/shared';
import { BadRequestException, ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { changePasswordSchema, loginSchema } from '@shiye/shared';
import type { z } from 'zod';
import bcrypt from 'bcryptjs';
import type { SessionUser } from '../../shared/auth.types.js';
import { credentialVersion } from '../../shared/auth.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { EncryptionService } from '../security/encryption.service.js';

type LoginInput = z.infer<typeof loginSchema>;
type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService, private readonly encryption: EncryptionService) {}

  private challenges=new Map<string,{ip:string;answer:string;until:number}>();
  private attempts=new Map<string,{count:number;until:number}>();
  challenge(ip:string) {
    const now=Date.now();
    for(const store of [this.challenges,this.attempts])for(const [id,row] of store)if(row.until<now)store.delete(id);
    const rate=this.attempts.get(ip)||{count:0,until:now+60000};
    if(++rate.count>15||this.challenges.size>=2000)throw new BadRequestException('请求频繁，请稍后再试');
    this.attempts.set(ip,rate);
    const a=randomInt(1,20), b=randomInt(1,20), id=randomUUID();
    this.challenges.set(id,{ip,answer:String(a+b),until:now+180000});
    return {id,question:a+' + '+b+' = ?'};
  }
  async register(ip:string,input:z.infer<typeof registrationSchema>) {
    const challenge=this.challenges.get(input.challengeId);
    this.challenges.delete(input.challengeId);
    if(!challenge||challenge.ip!==ip||challenge.until<Date.now()||challenge.answer!==input.answer)throw new BadRequestException('验证答案错误或已过期');
    const loginPasswordHash=await bcrypt.hash(input.password,12);
    try{
      const customer=await this.prisma.customer.create({data:{name:input.name,loginUsername:input.username,loginPasswordHash,email:input.email},select:{id:true,loginUsername:true}});
      return {role:'user' as const,customerId:customer.id,username:customer.loginUsername,credentialVersion:credentialVersion(loginPasswordHash)};
    }catch{throw new BadRequestException('无法注册，请检查账号是否已经使用');}
  }

  async login(input: LoginInput) {
    if (input.entry === 'admin') {
      const admin = await this.prisma.adminUser.findUnique({ where: { username: input.username } });
      if (!admin || admin.status !== 'active') throw new UnauthorizedException('账号或密码错误');
      const valid = await bcrypt.compare(input.password, admin.passwordHash);
      if (!valid) throw new UnauthorizedException('账号或密码错误');
      return { role: 'admin' as const, username: admin.username, userId: admin.id, credentialVersion: credentialVersion(admin.passwordHash) };
    }

    const customer = await this.prisma.customer.findUnique({ where: { loginUsername: input.username } });
    if (!customer || customer.status !== 'active') throw new UnauthorizedException('账号或密码错误');
    const valid = await bcrypt.compare(input.password, customer.loginPasswordHash);
    if (!valid) throw new UnauthorizedException('账号或密码错误');
    return { role: 'user' as const, username: customer.loginUsername, customerId: customer.id, credentialVersion: credentialVersion(customer.loginPasswordHash) };
  }

  async logout() {
    return { message: '已退出登录' };
  }

  async changePassword(user: SessionUser, input: ChangePasswordInput) {
    if (user.role === 'admin') {
      if (!user.userId) throw new UnauthorizedException('登录已失效，请重新登录');
      const admin = await this.prisma.adminUser.findUnique({ where: { id: user.userId } });
      if (!admin || admin.status !== 'active') throw new NotFoundException('管理员不存在或已禁用');

      await this.assertPassword(input.currentPassword, admin.passwordHash);
      const passwordHash = await bcrypt.hash(input.newPassword, 12);
      await this.prisma.adminUser.update({ where: { id: admin.id }, data: { passwordHash } });
      return { message: '密码已修改，请重新登录' };
    }

    return this.updateCredentials(user, input);
  }

  async updateCredentials(user: SessionUser, input: z.infer<typeof userCredentialsSchema>) {
    if (user.role !== 'user' || !user.customerId) throw new UnauthorizedException('请使用用户账号登录');
    const customer = await this.prisma.customer.findUnique({ where: { id: user.customerId } });
    if (!customer || customer.status !== 'active' ||
        user.credentialVersion !== credentialVersion(customer.loginPasswordHash)) {
      throw new UnauthorizedException('登录已失效，请重新登录');
    }
    await this.assertPassword(input.currentPassword, customer.loginPasswordHash);
    const username = input.username ?? customer.loginUsername;
    if (username === customer.loginUsername && !input.newPassword) throw new BadRequestException('用户名没有变化');
    // Rotate the hash on rename too, so every earlier session is revoked.
    const loginPasswordHash = await bcrypt.hash(input.newPassword ?? input.currentPassword, 12);
    try {
      await this.prisma.customer.update({
        where: {
          id: customer.id, status: 'active', loginUsername: customer.loginUsername,
          loginPasswordHash: customer.loginPasswordHash
        },
        data: {
          loginUsername: username,
          name: customer.name === customer.loginUsername ? username : undefined,
          loginPasswordHash,
          loginPasswordEnc: input.newPassword ? this.encryption.encrypt(input.newPassword) : undefined
        }
      });
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === 'P2002') throw new ConflictException('用户名已被使用');
      if (code === 'P2025') throw new ConflictException('账户已变更，请重新登录');
      throw error;
    }
    return { username, message: '登录信息已更新，请重新登录' };
  }

  private async assertPassword(plain: string, hash: string) {
    const valid = await bcrypt.compare(plain, hash);
    if (!valid) throw new BadRequestException('当前密码错误');
  }
}
