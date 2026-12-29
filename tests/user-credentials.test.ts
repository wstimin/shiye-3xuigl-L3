import assert from 'node:assert/strict';
import test from 'node:test';
import bcrypt from 'bcryptjs';
import { userCredentialsSchema } from '@shiye/shared';
import { AuthService } from '../apps/api/src/modules/auth/auth.service.js';
import { credentialVersion } from '../apps/api/src/shared/auth.guard.js';

const password = 'fixture-pass-01';
async function fixture(name = 'sample') {
  const row = {
    id: 'c1', status: 'active', name, loginUsername: 'sample',
    loginPasswordHash: await bcrypt.hash(password, 4), loginPasswordEnc: 'initial'
  };
  const auth = new AuthService({ customer: {
    findUnique: async ({where}: any) => where.id === row.id || where.loginUsername === row.loginUsername ? {...row} : null,
    update: async ({where, data}: any) => {
      if (data.loginUsername === 'taken') throw {code:'P2002'};
      if (where.id !== row.id || where.loginPasswordHash !== row.loginPasswordHash) throw {code:'P2025'};
      Object.assign(row, Object.fromEntries(Object.entries(data).filter(([,v]) => v !== undefined)));
    }
  }} as never, {encrypt: () => 'rotated'} as never);
  const user = { role: 'user' as const, username: 'sample', customerId: row.id, credentialVersion: credentialVersion(row.loginPasswordHash) };
  return { auth, user, row };
}

test('credentials require authentication and one valid change', async () => {
  const {auth, user} = await fixture();
  for (const patch of [{}, {username:'a b'}, {newPassword:'short'}, {newPassword:'字'.repeat(25)}, {username:'abc',customerId:'other'}]) {
    assert.equal(userCredentialsSchema.safeParse({currentPassword: password,...patch}).success, false);
  }
  await assert.rejects(auth.updateCredentials({...user,role:'admin'}, {currentPassword:password,username:'other'}), /用户账号/);
  await assert.rejects(auth.updateCredentials(user, {currentPassword:'wrong',username:'other'}), /当前密码错误/);
  await assert.rejects(auth.updateCredentials(user, {currentPassword:password,username:'taken'}), /用户名已被使用/);
});

test('renaming keeps the password and customer ID, but invalidates the old session', async () => {
  const { auth, user, row } = await fixture();
  const change = {currentPassword: password,username:'new.name'};
  await auth.updateCredentials(user, change);
  assert.equal(row.name, 'new.name');
  assert.equal(row.loginPasswordEnc, 'initial');
  await assert.rejects(auth.updateCredentials(user, change), /登录已失效/);
  await assert.rejects(auth.login({entry:'user',username:'sample',password}));
  const fresh = await auth.login({entry:'user',username:'new.name',password});
  assert.equal(fresh.customerId,user.customerId);
  assert.notEqual(fresh.credentialVersion,user.credentialVersion);
});

test('a combined update retains a custom display name and replaces the password atomically', async () => {
  const { auth, user, row } = await fixture('Independent name');
  const input = {currentPassword:password,username:'new-name',newPassword:'fixture-pass-02'};
  const results = await Promise.allSettled([auth.updateCredentials(user,input),auth.updateCredentials(user,input)]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(row.name, 'Independent name');
  assert.equal(row.loginPasswordEnc, 'rotated');
  await assert.rejects(auth.login({entry:'user',username:'new-name',password}));
  assert.equal((await auth.login({entry:'user',username:'new-name',password:input.newPassword})).customerId, row.id);
});
