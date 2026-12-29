<script setup lang="ts">
import { defaultRealityMinVersion, randomUuid } from '@shiye/shared';
import RemarkTemplate from './RemarkTemplate.vue';
import RealityProbe from './RealityProbe.vue';
import XuiTlsCertificates from './XuiTlsCertificates.vue';
import { nativeInboundSettings, nativeInboundStream, xrayTransportDefaults, mapEntry, inboundFieldGroups } from '../xray-inbound-fields';
import { computed, ref } from "vue";
import { ElMessage } from "element-plus";
import { ArrowUp, ArrowDown, Plus, Trash2 } from "lucide-vue-next";
import {
  fieldLabel,
  decodePanelValue,
  encodePanelValue,
  emptyPanelItem,
  clonePanelValue,
  xrayProtocolSettings,
  fieldOptions,
  initialValue,
  isSecretField,
  normalizeSchema,
  objectPresets,
  optionLabels,
  type FieldSchema,
  type PanelRecord,
} from "../panel-fields";

defineOptions({ name: "PanelFields" });
const props = withDefaults(
  defineProps<{
    modelValue: unknown;
    schema?: FieldSchema;
    field?: string;
    readonly?: boolean;
    disabled?: boolean;
    choices?: Record<string, { value: string | number; label: string }[]>;
    immutable?: string[];
    presets?: Record<string, PanelRecord>;
    required?: boolean;
    fileFields?: string[];
    compact?: boolean;
    panelServerId?: string;
    omit?: string[];
  }>(),
  {
    field: "",
    readonly: false,
    disabled: false,
    immutable: () => [
      "id",
      "createdAt",
      "updatedAt",
      "clientStats",
      "hasApiToken",
      "up",
      "down",
    ],
  },
);
const emit = defineEmits<{ "update:modelValue": [value: unknown] }>();
const serialized = computed(() => {
  if (typeof props.modelValue !== 'string' || isSecretField(props.field)) return undefined;
  const value = decodePanelValue(props.modelValue, props.field);
  return value && typeof value === 'object' ? value : undefined;
});

const uploadName = ref("");
const mapKey = ref('');
const schema = computed(() => normalizeSchema(props.schema));
const isArray = computed(
  () => Array.isArray(props.modelValue) || schema.value.type === "array",
);
const isObject = computed(
  () =>
    !isArray.value &&
    (Boolean(props.modelValue && typeof props.modelValue === "object") ||
      schema.value.type === "object" ||
      Boolean(schema.value.properties)),
);
const keys = computed(() =>
  [
    ...new Set([
      ...Object.keys((isObject.value ? props.modelValue : {}) || {}),
      ...Object.keys(schema.value.properties || {}),
      ...(props.compact && props.field === 'realitySettings' ? ['minClientVer'] : []),
    ]),
  ].filter((key) => !["__proto__", "prototype", "constructor", ...(props.omit || [])].includes(key)),
);
const fieldGroups = computed(() => props.compact ? inboundFieldGroups(keys.value, record.value, props.field) : [{ advanced: false, keys: keys.value, title: '' }]);
const items = computed(() =>
  Array.isArray(props.modelValue) ? props.modelValue : [],
);
const record = computed(() => (props.modelValue || {}) as PanelRecord);
const options = computed(() => {
  const choices = props.choices?.[props.field];
  if (choices) return choices;
  const fallback = fieldOptions[props.field];
  const list =
    schema.value.enum ||
    (props.modelValue === undefined ||
    props.modelValue === "" ||
    fallback?.includes(String(props.modelValue))
      ? fallback
      : undefined);
  return list?.map((value) => ({
    value: value as string | number,
    label: optionLabels[String(value)] || String(value),
  }));
});
const boolean = computed(
  () =>
    typeof props.modelValue === "boolean" || schema.value.type === "boolean",
);
const numeric = computed(
  () =>
    typeof props.modelValue === "number" ||
    ["integer", "number"].includes(schema.value.type || ""),
);
const quota = computed(
  () => ["totalGB", "volume", "total"].includes(props.field) && numeric.value,
);
const date = computed(
  () =>
    ["expiryTime", "expiresAt", "expiry"].includes(props.field) &&
    numeric.value,
);
const secret = computed(() => isSecretField(props.field));
const multiline = computed(
  () =>
    /certificate|certContent|privateKey|publicKey/.test(props.field) &&
    String(props.modelValue || "").includes("\n"),
);
const display = computed(() => {
  if (date.value)
    return Number(props.modelValue) > 0
      ? new Date(
          Number(props.modelValue) * (props.field === "expiry" ? 1000 : 1),
        ).toLocaleString("zh-CN")
      : "不限期";
  if (quota.value)
    return Number(props.modelValue) > 0
      ? `${(Number(props.modelValue) / 1024 ** 3).toFixed(2)} GB`
      : "不限量";
  if (
    props.modelValue === null ||
    props.modelValue === undefined ||
    props.modelValue === ""
  )
    return "未设置";
  return optionLabels[String(props.modelValue)] || String(props.modelValue);
});
const inputValue = computed(() => {
  if (quota.value) return Number(props.modelValue || 0) / 1024 ** 3;
  if (date.value) {
    if (!Number(props.modelValue)) return "";
    const value = new Date(
      Number(props.modelValue) * (props.field === "expiry" ? 1000 : 1),
    );
    return new Date(value.getTime() - value.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
  }
  return props.modelValue as string | number | undefined;
});
function updateInput(event: Event) {
  const value = (event.target as HTMLInputElement).value;
  emit(
    "update:modelValue",
    date.value
      ? value
        ? new Date(value).getTime() / (props.field === "expiry" ? 1000 : 1)
        : 0
      : quota.value
        ? Math.round(Number(value) * 1024 ** 3)
        : numeric.value
          ? Number(value)
          : value,
  );
}
function changeKey(key: string, value: unknown) {
  const next = { ...record.value, [key]: value };
  if (
    key === "protocol" &&
    record.value.settings &&
    typeof record.value.settings === "object" &&
    value !== record.value.protocol
  ) {
    next.settings = props.field === 'outbounds' ? xrayProtocolSettings(String(value), true) : nativeInboundSettings(String(value)) || xrayProtocolSettings(String(value), false);
    if (props.field !== 'outbounds' && 'streamSettings' in record.value) {
      next.streamSettings = nativeInboundStream(String(value), (record.value.streamSettings || {}) as PanelRecord);
      if (['wireguard', 'amneziawg', 'mtproto', 'tuic'].includes(String(value)) && record.value.sniffing) next.sniffing = { enabled: false };
    }
  }
  if (props.field === "streamSettings" && key === "security") {
    if (value === "tls" && !next.tlsSettings)
      next.tlsSettings = {
        serverName: "",
        certificates: [{ certificateFile: "", keyFile: "" }],
        alpn: [],
      };
    if (value === "reality" && !next.realitySettings)
      next.realitySettings = {
        target: "",
        serverNames: [],
        privateKey: "",
        ...(props.compact ? { minClientVer: defaultRealityMinVersion } : {}),
        shortIds: [randomUuid().replace(/-/g, '').slice(0, 16)],
      };
  }
  if (props.field === "streamSettings" && key === "network") {
    const settingsKey = `${String(value)}Settings`;
    if (xrayTransportDefaults[String(value)] && !next[settingsKey])
      next[settingsKey] = clonePanelValue(xrayTransportDefaults[String(value)]);
    if (value === 'kcp') next.security = 'none';
  }
  emit("update:modelValue", next);
}
function addMapEntry() {
  try { emit('update:modelValue', mapEntry(record.value, mapKey.value.trim(), '')); mapKey.value = ''; }
  catch (error) { ElMessage.error((error as Error).message); }
}
function renameMapEntry(key: string, event: Event) {
  try { emit('update:modelValue', mapEntry(record.value, (event.target as HTMLInputElement).value.trim(), record.value[key], key)); }
  catch (error) { (event.target as HTMLInputElement).value = key; ElMessage.error((error as Error).message); }
}
function changeItem(index: number, value: unknown) {
  const copy = [...items.value];
  copy[index] = value;
  emit("update:modelValue", copy);
}
function moveItem(index: number, offset: number) {
  const copy = [...items.value];
  [copy[index], copy[index + offset]] = [copy[index + offset], copy[index]];
  emit("update:modelValue", copy);
}
function addItem() {
  const itemSchema = schema.value.items;
  const sample = items.value[0];
  const preset =
    props.presets?.[props.field] ||
    (sample === undefined ? objectPresets[props.field] : undefined);
  const value = preset
    ? clonePanelValue(preset)
    : itemSchema
      ? initialValue(itemSchema)
      : sample && typeof sample === "object"
        ? emptyPanelItem(sample)
        : typeof sample === "number"
          ? 0
          : "";
  if (props.field === "clients" && value && typeof value === "object")
    (value as PanelRecord).id = randomUuid();
  emit("update:modelValue", [...items.value, value]);
}
async function copyValue() {
  try {
    await navigator.clipboard.writeText(String(props.modelValue || ""));
    ElMessage.success("已复制");
  } catch {
    ElMessage.error("复制失败，请展开后手动复制");
  }
}
async function readConfig(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (!file) return;
  if (file.size > 2 * 1024 ** 2) {
    ElMessage.error("配置文件不能超过 2 MB");
    return;
  }
  try {
    const text = await file.text();
    JSON.parse(text);
    emit("update:modelValue", text);
    uploadName.value = file.name;
  } catch {
    ElMessage.error("无法读取配置，请选择从面板导出的文件");
  }
}
</script>

<template>
  <PanelFields v-if="serialized" :model-value="serialized" :schema="{ ...schema, type: Array.isArray(serialized) ? 'array' : 'object' }" :field="field" :readonly="readonly" :disabled="disabled" :choices="choices" :immutable="immutable" :presets="presets" :required="required" :file-fields="fileFields" :compact="compact" :panel-server-id="panelServerId" :omit="omit" @update:model-value="emit('update:modelValue', encodePanelValue($event, modelValue, field))" />
  <XuiTlsCertificates v-else-if="compact && field === 'certificates' && panelServerId && !readonly" :model-value="items" :server-id="panelServerId" :disabled="disabled" @update:model-value="emit('update:modelValue', $event)" />
  <div v-else-if="isObject && !readonly && ['headers', 'portMap', 'hosts'].includes(field)" class="panel-map-editor">
    <div v-for="key in keys" :key="key" class="panel-map-row"><input :value="key" :aria-label="field === 'portMap' ? '来源端口' : '项目名称'" :disabled="disabled" @change="renameMapEntry(key, $event)" /><PanelFields :model-value="record[key]" :field="key" :disabled="disabled" @update:model-value="changeKey(key, $event)" /><button type="button" class="hub-link danger" :disabled="disabled" @click="emit('update:modelValue', Object.fromEntries(Object.entries(record).filter(([name]) => name !== key)))">删除</button></div>
    <div class="panel-map-row"><input v-model="mapKey" :aria-label="field === 'portMap' ? '新增来源端口' : '新增项目名称'" :placeholder="field === 'portMap' ? '来源端口，例如 8080' : '输入项目名称'" :disabled="disabled" /><button type="button" class="hub-button" :disabled="disabled || !mapKey.trim()" @click="addMapEntry">添加{{ field === 'portMap' ? '端口映射' : '项目' }}</button></div>
  </div>
  <div
    v-else-if="isObject"
    class="panel-fields"
    :class="{ 'is-readonly': readonly }"
  >
    <RealityProbe v-if="compact && !readonly && field === 'realitySettings' && panelServerId" :server-id="panelServerId" :model-value="record" :disabled="disabled" @update:model-value="emit('update:modelValue', $event)" />
    <component v-for="(group, index) in fieldGroups" :key="group.title || String(group.advanced) + index" :is="group.advanced ? 'details' : group.title ? 'fieldset' : 'div'" :class="group.advanced ? 'panel-advanced' : group.title ? 'panel-inbound-section' : 'panel-fields panel-field-group'">
    <legend v-if="group.title">{{ group.title }}</legend>
    <summary v-if="group.advanced">高级设置 <small>{{ group.keys.length }} 项 · 按需调整</small></summary>
    <div :class="group.advanced || group.title ? 'panel-fields' : 'panel-field-group'">
    <div
      v-for="key in group.keys"
      :key="key"
      class="panel-field"
      :class="{
        'panel-field-nested':
          (record[key] && typeof record[key] === 'object') ||
          schema.properties?.[key]?.type === 'object' ||
          schema.properties?.[key]?.type === 'array',
      }"
    >
      <div v-if="!(compact && !field && ['settings', 'streamSettings'].includes(key))" class="panel-field-label">
        {{ fieldLabel(key)
        }}<span v-if="schema.required?.includes(key)" class="required-mark">
          *</span
        >
      </div>
      <PanelFields
        :model-value="key === 'minClientVer' ? record[key] ?? record.minClient : record[key]"
        :schema="schema.properties?.[key]"
        :field="key"
        :readonly="
          readonly ||
          (immutable.includes(key) &&
            (key !== 'id' || typeof record[key] === 'number'))
        "
        :disabled="disabled"
        :choices="choices"
        :immutable="immutable"
        :presets="presets"
        :file-fields="fileFields"
        :required="schema.required?.includes(key)"
        :compact="compact"
        :panel-server-id="panelServerId"
        @update:model-value="changeKey(key, $event)"
      />
    </div>
    </div>
    </component>
    <span v-if="!keys.length" class="muted-text">{{
      readonly ? "暂无设置" : "此项无需额外填写"
    }}</span>
  </div>
  <div v-else-if="isArray" class="panel-field-array">
    <div v-for="(item, index) in items" :key="index" class="panel-array-item">
      <div v-if="item && typeof item === 'object'" class="panel-array-heading">
      <span class="panel-array-index">第 {{ index + 1 }} 项</span>
      <div v-if="!readonly" class="panel-array-order">
        <button type="button" class="icon-button" :disabled="disabled || index === 0" :aria-label="`上移${fieldLabel(field)}第 ${index + 1} 项`" @click="moveItem(index, -1)"><ArrowUp :size="14" /></button>
        <button type="button" class="icon-button" :disabled="disabled || index === items.length - 1" :aria-label="`下移${fieldLabel(field)}第 ${index + 1} 项`" @click="moveItem(index, 1)"><ArrowDown :size="14" /></button>
      </div>
      </div>
      <PanelFields
        :model-value="item"
        :schema="schema.items"
        :field="field"
        :readonly="readonly"
        :disabled="disabled"
        :choices="choices"
        :immutable="immutable"
        :presets="presets"
        :compact="compact"
        :panel-server-id="panelServerId"
        @update:model-value="changeItem(index, $event)"
      />
      <button
        v-if="!readonly"
        type="button"
        class="icon-button danger"
        :disabled="disabled"
        :aria-label="`移除${fieldLabel(field)}第 ${index + 1} 项`"
        @click="
          emit(
            'update:modelValue',
            items.filter((_, i) => i !== index),
          )
        "
      >
        <Trash2 :size="14" />
      </button>
    </div>
    <button
      v-if="!readonly"
      class="hub-button"
      type="button"
      :disabled="disabled"
      @click="addItem"
    >
      <Plus :size="14" />添加{{ fieldLabel(field) }}
    </button>
    <span v-else-if="!items.length" class="muted-text">暂无记录</span>
  </div>
  <div v-else-if="readonly" class="panel-field-value">
    <span>{{ display }}</span
    ><template v-if="secret && modelValue"
      ><button type="button" class="hub-link" @click="copyValue">
        复制
      </button></template
    >
  </div>
  <RemarkTemplate v-else-if="field === 'remarkTemplate'" :model-value="String(modelValue || '')" :disabled="disabled" @update:model-value="emit('update:modelValue', $event)" />
  <div v-else-if="fileFields?.includes(field)" class="panel-field-input">
    <input
      type="file"
      accept=".json"
      :aria-label="'选择' + fieldLabel(field) + '文件'"
      :disabled="disabled"
      @change="readConfig"
    /><small>{{ uploadName || "选择从面板导出的配置文件" }}</small>
  </div>
  <label v-else-if="boolean" class="panel-switch"
    ><input
      type="checkbox"
      :checked="Boolean(modelValue)"
      :disabled="disabled"
      @change="
        emit('update:modelValue', ($event.target as HTMLInputElement).checked)
      "
    /><span>{{ modelValue ? "已启用" : "未启用" }}</span></label
  >
  <select
    v-else-if="options"
    :value="modelValue"
    :aria-label="fieldLabel(field)"
    :disabled="disabled"
    :required="required"
    @change="
      emit(
        'update:modelValue',
        typeof modelValue === 'number' || schema.type === 'integer'
          ? Number(($event.target as HTMLSelectElement).value)
          : ($event.target as HTMLSelectElement).value,
      )
    "
  >
    <option v-if="modelValue === undefined || modelValue === ''" value="">
      请选择
    </option>
    <option
      v-if="modelValue && !options.some((item) => item.value === modelValue)"
      :value="String(modelValue)"
    >
      {{ optionLabels[String(modelValue)] || modelValue }}
    </option>
    <option v-for="option in options" :key="option.value" :value="option.value">
      {{ option.label }}
    </option>
  </select>
  <textarea
    v-else-if="multiline"
    :value="String(modelValue || '')"
    :aria-label="fieldLabel(field)"
    :disabled="disabled"
    rows="5"
    @input="updateInput"
  />
  <div v-else class="panel-field-input">
    <input
      :type="
        date
          ? 'datetime-local'
          : numeric
            ? 'number'
            : 'text'
      "
      :value="inputValue"
      :placeholder="field === 'minClientVer' ? '例如 1.0.0，留空使用内核默认值' : undefined"
      :aria-label="fieldLabel(field)"
      :disabled="disabled"
      :required="required"
      :step="
        quota
          ? 'any'
          : schema.type === 'integer'
            ? '1'
            : numeric
              ? 'any'
              : undefined
      "
      :min="quota ? 0 : undefined"
      autocomplete="off"
      @input="updateInput"
    />
    <small v-if="quota">GB，0 表示不限量</small
    ><small v-if="date">留空表示不限期</small>
  </div>
</template>

<style scoped>
.panel-map-editor { display: grid; gap: 12px; }
.panel-map-row { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; min-width: 0; }
.panel-map-row > input { flex: 1; min-width: 120px; }
.panel-map-row > :nth-child(2) { flex: 1; min-width: 120px; }
.panel-field-group { display: contents; }
.panel-inbound-section { grid-column: 1 / -1; min-width: 0; margin: 0; padding: 16px 0 0; border: 0; border-top: 1px solid var(--border); }
.panel-inbound-section > legend { padding: 0 12px 0 0; color: var(--text); font-size: 14px; font-weight: 600; }
.panel-advanced, .panel-fields > .reality-probe { grid-column: 1 / -1; min-width: 0; }
.panel-advanced { border: 1px solid var(--border); border-radius: 8px; padding: 14px 16px; }
.panel-advanced > summary { cursor: pointer; color: var(--text); font-weight: 600; }
.panel-advanced > summary small { color: var(--muted); font-weight: 400; margin-left: 8px; }
.panel-advanced[open] > summary { margin-bottom: 18px; }
</style>
