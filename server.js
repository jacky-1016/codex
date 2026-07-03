const http = require("node:http");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const os = require("node:os");
let chromium;

function getChromium() {
  if (chromium) return chromium;
  try {
    ({ chromium } = require("playwright-core"));
    return chromium;
  } catch {
    throw new Error("采集组件尚未安装，请在项目目录运行：npm install");
  }
}

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, "data", "products");
const SHARE_DIR = path.join(ROOT, "data", "shares");
const ORDER_DIR = path.join(ROOT, "data", "orders");
const B_ORDER_DIR = path.join(ROOT, "data", "b-orders");
const AUTH_FILE = path.join(ROOT, "data", "auth.json");
const FINANCE_FILE = path.join(ROOT, "data", "finance.json");
const AUDIT_LOG_FILE = path.join(ROOT, "data", "audit-logs.json");
const RECHARGE_PROOF_DIR = path.join(ROOT, "data", "recharge-proofs");
const PROFILE_DIR = path.join(ROOT, "data", "chrome-profile");
const BACKUP_DIR = path.join(ROOT, "backups");
const BATCH_FILE = path.join(ROOT, "data", "batch-queue.json");
const HOST = process.env.HOST || "0.0.0.0";
const PORT = Number(process.env.PORT || 8000);
const CHROME_PATH = process.env.CHROME_PATH ||
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const SHARE_LIFETIME_MS = 24 * 60 * 60 * 1000;
const BATCH_PROCESSING_TIMEOUT_MS = 2 * 60 * 1000;
const MAX_JSON_BODY_BYTES = 8 * 1024 * 1024;
const LOCAL_BROWSER_COLLECT_ENABLED = process.env.LOCAL_BROWSER_COLLECT_ENABLED !== "false";
const BACKUP_RETENTION_DAYS = Math.max(1, Number(process.env.BACKUP_RETENTION_DAYS) || 14);
const TRUST_PROXY = process.env.TRUST_PROXY === "true";
const rateLimits = new Map();
let giftClaimQueue = Promise.resolve();
let financeQueue = Promise.resolve();
const rateLimitCleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, value] of rateLimits) {
    if (value.resetAt <= now) rateLimits.delete(key);
  }
}, 10 * 60 * 1000);
rateLimitCleanupTimer.unref();

function passwordHash(password, salt) {
  return crypto.scryptSync(String(password), salt, 64).toString("hex");
}

function randomText(length = 10) {
  return crypto.randomBytes(length).toString("base64url").slice(0, length);
}

async function readAuthStore() {
  let store;
  try {
    store = JSON.parse(await fsp.readFile(AUTH_FILE, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw new Error(`账号数据读取失败，请先从备份恢复 data/auth.json：${error.message}`);
    }
  }
  if (!store) {
    const salt = crypto.randomBytes(16).toString("hex");
    store = {
      secret: crypto.randomBytes(32).toString("hex"),
      collectorKey: crypto.randomBytes(32).toString("base64url"),
      users: [{
        id: "root-admin",
        username: "admin",
        employeeName: "最高管理员",
        role: "superadmin",
        salt,
        passwordHash: passwordHash("Woxuanku2026!", salt),
        authVersion: 1,
        createdAt: new Date().toISOString()
      }],
      customers: [],
      invitations: []
    };
    await writeAuthStore(store);
  } else if (!Array.isArray(store.users)) {
    const legacyAdmin = store.admin;
    store.users = [{
      id: "root-admin",
      username: "admin",
      employeeName: "最高管理员",
      role: "superadmin",
      salt: legacyAdmin.salt,
      passwordHash: legacyAdmin.passwordHash,
      authVersion: legacyAdmin.authVersion || 1,
      createdAt: legacyAdmin.createdAt || new Date().toISOString()
    }];
    delete store.admin;
    await writeAuthStore(store);
  }
  if (!store.collectorKey) {
    store.collectorKey = crypto.randomBytes(32).toString("base64url");
    await writeAuthStore(store);
  }
  if (!store.users.some((user) => user.role === "finance")) {
    const salt = crypto.randomBytes(16).toString("hex");
    store.users.push({
      id: "fixed-finance",
      username: "finance",
      employeeName: "财务",
      role: "finance",
      salt,
      passwordHash: passwordHash("Finance2026!", salt),
      authVersion: 1,
      createdAt: new Date().toISOString()
    });
    await writeAuthStore(store);
  }
  await fsp.chmod(AUTH_FILE, 0o600);
  return store;
}

async function writeAuthStore(store) {
  await fsp.mkdir(path.dirname(AUTH_FILE), { recursive: true });
  const tempFile = `${AUTH_FILE}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tempFile, JSON.stringify(store, null, 2), {
    encoding: "utf8",
    mode: 0o600
  });
  await fsp.rename(tempFile, AUTH_FILE);
  await fsp.chmod(AUTH_FILE, 0o600);
  return store;
}

function createToken(payload, secret) {
  const body = Buffer.from(JSON.stringify({
    ...payload,
    expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000
  })).toString("base64url");
  const signature = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${signature}`;
}

function publicStaffUser(user) {
  return {
    id: user.id,
    username: user.username,
    employeeName: user.employeeName,
    role: user.role,
    isSuperAdmin: user.role === "superadmin",
    isFinance: user.role === "finance",
    isDispatcher: user.role === "dispatcher",
    disabled: Boolean(user.disabled),
    createdAt: user.createdAt
  };
}

function staffRole(inputRole) {
  return ["user", "service", "dispatcher", "admin"].includes(inputRole) ? inputRole : "user";
}

function validateStaffUsername(username) {
  if (!/^[\p{L}\p{N}_]{2,30}$/u.test(username)) {
    throw new Error("后台用户名需为 2–30 位中文、字母、数字或下划线");
  }
}

function requireAdmin(user) {
  if (!["admin", "superadmin"].includes(user.accessRole)) {
    const error = new Error("只有管理员可以使用此功能");
    error.status = 403;
    throw error;
  }
}

function requireBOrderGiftCodeAccess(user) {
  if (!["superadmin", "dispatcher"].includes(user.accessRole)) {
    const error = new Error("只有最高管理员或放单员可以使用此功能");
    error.status = 403;
    throw error;
  }
}

function requireDispatcher(user) {
  if (user.accessRole !== "dispatcher") {
    const error = new Error("只有放单员可以使用此功能");
    error.status = 403;
    throw error;
  }
}

function requireFinanceAccess(user) {
  if (!["finance", "admin", "superadmin"].includes(user.accessRole)) {
    const error = new Error("只有管理员或财务可以使用此功能");
    error.status = 403;
    throw error;
  }
}

function requireRechargeAccess(user) {
  if (!["finance", "superadmin"].includes(user.accessRole)) {
    const error = new Error("只有最高管理员或财务可以充值");
    error.status = 403;
    throw error;
  }
}

function requireOrderAccess(user) {
  if (!["user", "service", "dispatcher", "finance", "admin", "superadmin"].includes(user.accessRole)) {
    const error = new Error("无权查看订单");
    error.status = 403;
    throw error;
  }
}

function requireNonServiceProductAccess(user) {
  if (user.role === "staff" && ["service", "dispatcher", "finance"].includes(user.accessRole)) {
    const error = new Error("当前账号无权查看产品列表");
    error.status = 403;
    throw error;
  }
}

function normalizeMskuList(input, { max = 10, allowEmpty = false } = {}) {
  const values = Array.isArray(input)
    ? input
    : String(input || "").split(/[\s,，、;；\n\r]+/);
  const seen = new Set();
  const list = [];
  for (const value of values) {
    const msku = String(value || "").trim().toUpperCase();
    if (!msku) continue;
    if (!/^MD[A-Z0-9]{1,20}$/.test(msku)) {
      throw new Error("MSKU 格式不正确，请使用 MD 开头的字母数字编码");
    }
    if (seen.has(msku)) continue;
    seen.add(msku);
    list.push(msku);
  }
  if (!allowEmpty && !list.length) throw new Error("请填写 MSKU");
  if (list.length > max) throw new Error(`MSKU 最多只能填写 ${max} 个`);
  return list;
}

function clientAddress(request) {
  if (TRUST_PROXY) {
    const forwarded = String(request.headers["x-real-ip"] || "").trim();
    if (forwarded) return forwarded.slice(0, 100);
  }
  return String(request.socket.remoteAddress || "unknown").replace(/^::ffff:/, "");
}

function enforceRateLimit(request, scope, limit, windowMs) {
  const now = Date.now();
  const key = `${scope}:${clientAddress(request)}`;
  const current = rateLimits.get(key);
  if (!current || current.resetAt <= now) {
    rateLimits.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  current.count += 1;
  if (current.count > limit) {
    const error = new Error("Too many requests. Please try again later.");
    error.status = 429;
    throw error;
  }
}

async function authenticateAny(request, roles) {
  let lastError;
  for (const role of roles) {
    try {
      return await authenticateRequest(request, role);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("请先登录");
}

async function authenticateCollector(request) {
  const key = String(request.headers["x-collector-key"] || "");
  const store = await readAuthStore();
  if (!key || key.length !== store.collectorKey.length ||
      !crypto.timingSafeEqual(Buffer.from(key), Buffer.from(store.collectorKey))) {
    const error = new Error("采集密钥无效");
    error.status = 401;
    throw error;
  }
}

async function collectorSettings(regenerate = false) {
  const store = await readAuthStore();
  if (regenerate) {
    store.collectorKey = crypto.randomBytes(32).toString("base64url");
    await writeAuthStore(store);
  }
  return { collectorKey: store.collectorKey };
}

async function authenticateRequest(request, role) {
  const token = String(request.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const [body, signature] = token.split(".");
  if (!body || !signature) {
    const error = new Error("请先登录");
    error.status = 401;
    throw error;
  }
  const store = await readAuthStore();
  const expected = crypto.createHmac("sha256", store.secret).update(body).digest("base64url");
  if (
    signature.length !== expected.length ||
    !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
  ) {
    const error = new Error("登录状态无效，请重新登录");
    error.status = 401;
    throw error;
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    const error = new Error("登录状态无效，请重新登录");
    error.status = 401;
    throw error;
  }
  if (payload.expiresAt <= Date.now() || payload.role !== role) {
    const error = new Error("登录状态已失效");
    error.status = 401;
    throw error;
  }
  if (role === "staff") {
    const user = store.users.find((item) => item.id === payload.id);
    if (!user) {
      const error = new Error("用户账号不存在");
      error.status = 401;
      throw error;
    }
    if (user.disabled) {
      const error = new Error("账号已停用");
      error.status = 403;
      throw error;
    }
    if (payload.authVersion !== (user.authVersion || 1)) {
      const error = new Error("账号信息已更新，请重新登录");
      error.status = 401;
      throw error;
    }
    return {
      ...payload,
      username: user.username,
      employeeName: user.employeeName,
      accessRole: user.role
    };
  }
  if (role === "customer") {
    const customer = store.customers.find((item) => item.id === payload.id);
    if (!customer) {
      const error = new Error("客户账号不存在");
      error.status = 401;
      throw error;
    }
    if (payload.authVersion !== (customer.authVersion || 1)) {
      const error = new Error("客户密码已更新，请重新登录");
      error.status = 401;
      throw error;
    }
    return { ...payload, companyName: customer.companyName, phone: customer.phone };
  }
  return payload;
}

async function createBackup() {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const destination = path.join(BACKUP_DIR, timestamp);
  await fsp.mkdir(destination, { recursive: true, mode: 0o700 });
  await fsp.chmod(destination, 0o700);
  const entries = [
    ["auth.json", path.join(ROOT, "data", "auth.json")],
    ["finance.json", FINANCE_FILE],
    ["batch-queue.json", BATCH_FILE],
    ["products", DATA_DIR],
    ["orders", ORDER_DIR],
    ["b-orders", B_ORDER_DIR],
    ["shares", SHARE_DIR]
  ];
  for (const [name, source] of entries) {
    try {
      await fsp.cp(source, path.join(destination, name), { recursive: true });
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  const folders = await fsp.readdir(BACKUP_DIR, { withFileTypes: true });
  const cutoff = Date.now() - BACKUP_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  await Promise.all(folders.filter((entry) => entry.isDirectory()).map(async (entry) => {
    const directory = path.join(BACKUP_DIR, entry.name);
    const stat = await fsp.stat(directory);
    if (stat.mtimeMs < cutoff) await fsp.rm(directory, { recursive: true, force: true });
  }));
  return destination;
}

async function adminLogin(input) {
  const store = await readAuthStore();
  const username = String(input.username || "").trim();
  const password = String(input.password || "");
  const user = store.users.find(
    (item) => item.username.toLowerCase() === username.toLowerCase()
  );
  if (!user || passwordHash(password, user.salt) !== user.passwordHash) {
    throw new Error("用户名或密码错误");
  }
  if (user.disabled) throw new Error("账号已停用，请联系最高管理员");
  return {
    token: createToken({
      role: "staff",
      id: user.id,
      authVersion: user.authVersion || 1
    }, store.secret),
    user: publicStaffUser(user)
  };
}

async function regenerateAdmin() {
  const store = await readAuthStore();
  const admin = store.users.find((user) => user.role === "superadmin");
  const password = randomText(14);
  const salt = crypto.randomBytes(16).toString("hex");
  admin.salt = salt;
  admin.passwordHash = passwordHash(password, salt);
  admin.authVersion = (admin.authVersion || 1) + 1;
  await writeAuthStore(store);
  return { username: admin.username, password };
}

async function createInvitation(user = null) {
  const store = await readAuthStore();
  let code;
  do {
    code = `WX${randomText(8).toUpperCase()}`;
  } while (store.invitations.some((item) => item.code === code));
  const creator = user
    ? store.users.find((item) => item.id === user.id)
    : null;
  const invitation = {
    code,
    used: false,
    createdAt: new Date().toISOString(),
    createdByStaffId: creator?.id || "",
    createdByStaffName: creator?.employeeName || "",
    createdByStaffRole: creator?.role || ""
  };
  store.invitations.unshift(invitation);
  await writeAuthStore(store);
  return invitation;
}

async function listInvitations() {
  return (await readAuthStore()).invitations;
}

async function registerCustomer(input) {
  const username = String(input.username || "").trim();
  const password = String(input.password || "");
  const companyName = String(input.companyName || "").trim();
  const phone = String(input.phone || "").trim();
  const invitationCode = String(input.invitationCode || "").trim().toUpperCase();
  if (!/^[A-Za-z0-9_]{4,30}$/.test(username)) throw new Error("用户名需为 4–30 位字母、数字或下划线");
  if (password.length < 6) throw new Error("密码至少需要 6 位");
  if (!companyName) throw new Error("公司名不能为空");
  if (!/^[0-9+()\-\s]{6,30}$/.test(phone)) throw new Error("请输入正确的电话");
  const store = await readAuthStore();
  if (store.customers.some((item) => item.username.toLowerCase() === username.toLowerCase())) {
    throw new Error("用户名已存在");
  }
  const invitation = store.invitations.find((item) => item.code === invitationCode && !item.used);
  if (!invitation) throw new Error("邀请码错误或已被使用");
  const salt = crypto.randomBytes(16).toString("hex");
  const customer = {
    id: crypto.randomUUID(),
    username,
    companyName,
    phone,
    serviceStaffId: invitation.createdByStaffRole === "service" ? invitation.createdByStaffId : "",
    salt,
    passwordHash: passwordHash(password, salt),
    authVersion: 1,
    createdAt: new Date().toISOString()
  };
  invitation.used = true;
  invitation.usedBy = customer.id;
  invitation.usedAt = new Date().toISOString();
  store.customers.push(customer);
  await writeAuthStore(store);
  return {
    token: createToken({
      role: "customer",
      id: customer.id,
      username,
      authVersion: customer.authVersion || 1
    }, store.secret),
    user: { id: customer.id, username, companyName, phone }
  };
}

async function customerLogin(input) {
  const store = await readAuthStore();
  const username = String(input.username || "").trim();
  const customer = store.customers.find(
    (item) => item.username.toLowerCase() === username.toLowerCase()
  );
  if (!customer || passwordHash(String(input.password || ""), customer.salt) !== customer.passwordHash) {
    throw new Error("用户名或密码错误");
  }
  return {
    token: createToken({
      role: "customer",
      id: customer.id,
      username: customer.username,
      authVersion: customer.authVersion || 1
    }, store.secret),
    user: {
      id: customer.id,
      username: customer.username,
      companyName: customer.companyName,
      phone: customer.phone
    }
  };
}

async function updateStaffProfile(id, input) {
  const password = String(input.password || "");
  const store = await readAuthStore();
  const user = store.users.find((item) => item.id === String(id || ""));
  if (!user) throw new Error("用户账号不存在");
  const username = String(input.username || user.username).trim();
  const employeeName = String(input.employeeName || user.employeeName).trim();
  if (user.role === "superadmin" && username !== "admin") {
    throw new Error("最高管理员用户名固定为 admin");
  }
  if (user.role === "finance" && username !== "finance") {
    throw new Error("财务账号用户名固定为 finance");
  }
  validateStaffUsername(username);
  if (store.users.some(
    (item) => item.id !== user.id && item.username.toLowerCase() === username.toLowerCase()
  )) throw new Error("用户名已存在");
  if (!employeeName) throw new Error("员工姓名不能为空");
  user.username = username;
  user.employeeName = employeeName;
  if (password) {
    if (password.length < 6) throw new Error("新密码至少需要 6 位");
    const salt = crypto.randomBytes(16).toString("hex");
    user.salt = salt;
    user.passwordHash = passwordHash(password, salt);
  }
  user.authVersion = (user.authVersion || 1) + 1;
  await writeAuthStore(store);
  return publicStaffUser(user);
}

async function addStaffUser(input) {
  const username = String(input.username || "").trim();
  const password = String(input.password || "");
  const employeeName = String(input.employeeName || "").trim();
  const role = staffRole(input.role);
  validateStaffUsername(username);
  if (password.length < 6) throw new Error("密码至少需要 6 位");
  if (!employeeName) throw new Error("员工姓名不能为空");
  const store = await readAuthStore();
  if (store.users.some((item) => item.username.toLowerCase() === username.toLowerCase())) {
    throw new Error("用户名已存在");
  }
  const salt = crypto.randomBytes(16).toString("hex");
  const user = {
    id: crypto.randomUUID(),
    username,
    employeeName,
    role,
    salt,
    passwordHash: passwordHash(password, salt),
    authVersion: 1,
    createdAt: new Date().toISOString()
  };
  store.users.push(user);
  await writeAuthStore(store);
  return publicStaffUser(user);
}

async function listStaffUsers() {
  return (await readAuthStore()).users.map(publicStaffUser);
}

async function updateStaffUser(id, input, operator) {
  const store = await readAuthStore();
  const user = store.users.find((item) => item.id === String(id || ""));
  if (!user) throw new Error("用户账号不存在");
  if (user.role === "superadmin") throw new Error("最高管理员只能修改自己的账号信息");
  if (user.role === "finance") {
    if (operator?.accessRole !== "superadmin") {
      throw new Error("只有最高管理员可以修改或停用财务账号");
    }
    const password = String(input.password || "");
    const nextDisabled = input.disabled === undefined ? Boolean(user.disabled) : Boolean(input.disabled);
    let changed = nextDisabled !== Boolean(user.disabled);
    if (password) {
      if (password.length < 6) throw new Error("新密码至少需要 6 位");
      const salt = crypto.randomBytes(16).toString("hex");
      user.salt = salt;
      user.passwordHash = passwordHash(password, salt);
      changed = true;
    }
    user.disabled = nextDisabled;
    if (changed) user.authVersion = (user.authVersion || 1) + 1;
    await writeAuthStore(store);
    return publicStaffUser(user);
  }
  const username = String(input.username || user.username).trim();
  const employeeName = String(input.employeeName || user.employeeName).trim();
  const role = staffRole(input.role);
  validateStaffUsername(username);
  if (!employeeName) throw new Error("员工姓名不能为空");
  if (store.users.some(
    (item) => item.id !== user.id && item.username.toLowerCase() === username.toLowerCase()
  )) throw new Error("用户名已存在");
  user.username = username;
  user.employeeName = employeeName;
  user.role = role;
  if (input.password) {
    if (String(input.password).length < 6) throw new Error("新密码至少需要 6 位");
    const salt = crypto.randomBytes(16).toString("hex");
    user.salt = salt;
    user.passwordHash = passwordHash(input.password, salt);
  }
  user.authVersion = (user.authVersion || 1) + 1;
  await writeAuthStore(store);
  return publicStaffUser(user);
}

async function deleteStaffUser(id) {
  const store = await readAuthStore();
  const index = store.users.findIndex((item) => item.id === String(id || ""));
  if (index < 0) throw new Error("用户账号不存在");
  if (store.users[index].role === "superadmin") throw new Error("最高管理员 admin 无法删除");
  if (store.users[index].role === "finance") throw new Error("固定财务账号无法删除");
  const [user] = store.users.splice(index, 1);
  await writeAuthStore(store);
  return publicStaffUser(user);
}

async function listCustomers() {
  const store = await readAuthStore();
  return store.customers.map((customer) => {
    const service = store.users.find((user) => user.id === customer.serviceStaffId);
    return {
    id: customer.id,
    username: customer.username,
    companyName: customer.companyName,
    phone: customer.phone,
    serviceStaffId: customer.serviceStaffId || "",
    serviceStaffName: service?.employeeName || "",
    createdAt: customer.createdAt
    };
  });
}

async function assignCustomerService(id, input) {
  const store = await readAuthStore();
  const customer = store.customers.find((item) => item.id === String(id || ""));
  if (!customer) throw new Error("客户账号不存在");
  const serviceStaffId = String(input.serviceStaffId || "").trim();
  if (serviceStaffId) {
    const service = store.users.find((user) => user.id === serviceStaffId && user.role === "service");
    if (!service) throw new Error("请选择有效的客服账号");
    customer.serviceStaffId = service.id;
  } else {
    customer.serviceStaffId = "";
  }
  await writeAuthStore(store);
  return { ok: true };
}

async function updateCustomerPassword(id, input) {
  const password = String(input.password || "");
  if (password.length < 6) throw new Error("新密码至少需要 6 位");
  const store = await readAuthStore();
  const customer = store.customers.find((item) => item.id === String(id || ""));
  if (!customer) throw new Error("客户账号不存在");
  const salt = crypto.randomBytes(16).toString("hex");
  customer.salt = salt;
  customer.passwordHash = passwordHash(password, salt);
  customer.authVersion = (customer.authVersion || 1) + 1;
  await writeAuthStore(store);
  return { ok: true };
}

async function deleteCustomer(id) {
  const store = await readAuthStore();
  const index = store.customers.findIndex((item) => item.id === String(id || ""));
  if (index < 0) throw new Error("客户账号不存在");
  const [customer] = store.customers.splice(index, 1);
  await writeAuthStore(store);
  return {
    id: customer.id,
    username: customer.username,
    companyName: customer.companyName
  };
}

async function updateCustomerProfile(id, input) {
  const store = await readAuthStore();
  const customer = store.customers.find((item) => item.id === String(id || ""));
  if (!customer) throw new Error("客户账号不存在");
  const username = String(input.username || customer.username).trim();
  const companyName = String(input.companyName || customer.companyName).trim();
  const phone = String(input.phone || customer.phone).trim();
  if (!/^[A-Za-z0-9_]{4,30}$/.test(username)) {
    throw new Error("用户名需为 4–30 位字母、数字或下划线");
  }
  if (store.customers.some(
    (item) => item.id !== customer.id && item.username.toLowerCase() === username.toLowerCase()
  )) throw new Error("用户名已存在");
  if (!companyName) throw new Error("公司名不能为空");
  if (!/^[0-9+()\-\s]{6,30}$/.test(phone)) throw new Error("请输入正确的电话");
  customer.username = username;
  customer.companyName = companyName;
  customer.phone = phone;
  if (input.password) {
    if (String(input.password).length < 6) throw new Error("新密码至少需要 6 位");
    const salt = crypto.randomBytes(16).toString("hex");
    customer.salt = salt;
    customer.passwordHash = passwordHash(input.password, salt);
  }
  customer.authVersion = (customer.authVersion || 1) + 1;
  await writeAuthStore(store);
  return {
    id: customer.id,
    username: customer.username,
    companyName: customer.companyName,
    phone: customer.phone
  };
}

function localNetworkAddress() {
  for (const addresses of Object.values(os.networkInterfaces())) {
    for (const address of addresses || []) {
      if (address.family === "IPv4" && !address.internal) return address.address;
    }
  }
  return "127.0.0.1";
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml"
};

function safeSku(value) {
  const sku = String(value || "").trim().replace(/[^A-Za-z0-9_-]/g, "").slice(0, 100);
  if (!sku) throw new Error("SKU 不能为空");
  return sku;
}

function makeMsku(skuValue) {
  const sku = safeSku(skuValue);
  return `MD${sku.slice(-5)}`;
}

function removeWalmartSource(value, options = {}) {
  let text = String(value || "").trim();
  text = text
    .replace(/\s*[-–—|]\s*Walmart\.com\s*$/i, "")
    .replace(/\s+at\s+Walmart\.com\b[.!]?/gi, "")
    .replace(/\bWalmart\.com\b[.!]?/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (options.description) text = text.replace(/^Buy\s+/i, "").trim();
  return text;
}

function productDir(sku) {
  return path.join(DATA_DIR, safeSku(sku));
}

function productFile(sku) {
  return path.join(productDir(sku), "product.json");
}

async function readJson(file) {
  try {
    return JSON.parse(await fsp.readFile(file, "utf8"));
  } catch {
    return null;
  }
}

function centsFromAmount(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("金额必须大于 0");
  return Math.round(amount * 100);
}

function amountFromCents(cents) {
  return Math.round(Number(cents || 0)) / 100;
}

async function readFinanceStore() {
  const store = await readJson(FINANCE_FILE) || {};
  return {
    version: 1,
    balances: store.balances && typeof store.balances === "object" ? store.balances : {},
    transactions: Array.isArray(store.transactions) ? store.transactions : []
  };
}

async function writeFinanceStore(store) {
  await fsp.mkdir(path.dirname(FINANCE_FILE), { recursive: true });
  const tempFile = `${FINANCE_FILE}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tempFile, JSON.stringify(store, null, 2), {
    encoding: "utf8",
    mode: 0o600
  });
  await fsp.rename(tempFile, FINANCE_FILE);
  await fsp.chmod(FINANCE_FILE, 0o600);
}

async function readAuditLogs() {
  const logs = await readJson(AUDIT_LOG_FILE);
  return Array.isArray(logs) ? logs : [];
}

async function writeAuditLogs(logs) {
  await fsp.mkdir(path.dirname(AUDIT_LOG_FILE), { recursive: true });
  const tempFile = `${AUDIT_LOG_FILE}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tempFile, JSON.stringify(logs.slice(0, 5000), null, 2), {
    encoding: "utf8",
    mode: 0o600
  });
  await fsp.rename(tempFile, AUDIT_LOG_FILE);
  await fsp.chmod(AUDIT_LOG_FILE, 0o600);
}

async function appendAuditLog({ request, user = null, action, targetType = "", targetId = "", summary = "", detail = {} }) {
  try {
    const logs = await readAuditLogs();
    const entry = {
      id: `L${Date.now()}${crypto.randomInt(1000, 9999)}`,
      createdAt: new Date().toISOString(),
      operatorId: user?.id || "",
      operatorName: user?.employeeName || user?.username || "系统",
      operatorRole: user?.accessRole || user?.role || "",
      action,
      targetType,
      targetId,
      summary,
      detail,
      ip: request ? clientAddress(request) : ""
    };
    logs.unshift(entry);
    await writeAuditLogs(logs);
    return entry;
  } catch (error) {
    console.error("写入操作日志失败：", error.message);
    return null;
  }
}

async function listAuditLogs(user) {
  if (!["finance", "admin", "superadmin"].includes(user.accessRole)) {
    const error = new Error("无权查看操作日志");
    error.status = 403;
    throw error;
  }
  const logs = await readAuditLogs();
  if (user.accessRole !== "finance") return logs;
  return logs.filter((log) =>
    String(log.action || "").startsWith("finance.") ||
    log.targetType === "finance"
  );
}

function withFinanceLock(operation) {
  const task = financeQueue.then(operation, operation);
  financeQueue = task.catch(() => {});
  return task;
}

function financeBalance(store, customerId) {
  if (!store.balances[customerId]) {
    store.balances[customerId] = {
      balanceCents: 0,
      totalRechargeCents: 0,
      totalDebitCents: 0,
      updatedAt: ""
    };
  }
  return store.balances[customerId];
}

function publicFinanceTransaction(transaction) {
  const relatedOrderParts = transaction.type === "gift-debit"
      ? [
          transaction.bOrderId ? `B品订单：${transaction.bOrderId}` : "",
          transaction.asin ? `ASIN：${transaction.asin}` : "",
          transaction.msku ? `MSKU：${transaction.msku}` : ""
        ].filter(Boolean)
    : [];
  const remark = transaction.type === "gift-debit" && /^赠品订单扣款[:：]/.test(transaction.remark || "")
    ? "赠品订单扣款"
    : transaction.remark;
  return {
    ...transaction,
    remark,
    proofImage: transaction.proofImage || "",
    proofFileName: transaction.proofFileName || "",
    amount: amountFromCents(transaction.amountCents),
    beforeBalance: amountFromCents(transaction.beforeBalanceCents),
    afterBalance: amountFromCents(transaction.afterBalanceCents),
    relatedOrderText: relatedOrderParts.join("\n") || "-"
  };
}

async function saveRechargeProof(transactionId, imageData) {
  if (!imageData) return { proofImage: "", proofFileName: "" };
  const decoded = decodeImageData(imageData);
  await fsp.mkdir(RECHARGE_PROOF_DIR, { recursive: true });
  const proofFileName = `${transactionId}.${decoded.extension}`;
  const proofFile = path.join(RECHARGE_PROOF_DIR, proofFileName);
  await fsp.writeFile(proofFile, decoded.buffer);
  return {
    proofImage: `/data/recharge-proofs/${proofFileName}`,
    proofFileName
  };
}

async function financeSummary() {
  const [store, auth] = await Promise.all([readFinanceStore(), readAuthStore()]);
  const staffById = new Map(auth.users.map((user) => [user.id, user]));
  const customers = auth.customers.map((customer) => {
    const balance = financeBalance(store, customer.id);
    const service = customer.serviceStaffId ? staffById.get(customer.serviceStaffId) : null;
    return {
      id: customer.id,
      username: customer.username,
      companyName: customer.companyName,
      phone: customer.phone,
      serviceStaffId: customer.serviceStaffId || "",
      serviceStaffName: service?.employeeName || service?.username || "",
      balance: amountFromCents(balance.balanceCents),
      totalRecharge: amountFromCents(balance.totalRechargeCents),
      totalDebit: amountFromCents(balance.totalDebitCents),
      updatedAt: balance.updatedAt || ""
    };
  });
  const transactions = store.transactions
    .slice()
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
    .map(publicFinanceTransaction);
  return { customers, transactions };
}

async function dashboardFinanceSummary(user) {
  if (!["service", "finance", "admin", "superadmin"].includes(user.accessRole)) {
    const error = new Error("无权查看客户余额");
    error.status = 403;
    throw error;
  }
  const summary = await financeSummary();
  if (user.accessRole !== "service") return summary;
  const customerIds = await staffCustomerIds(user);
  return {
    customers: summary.customers.filter((customer) => customerIds.has(customer.id)),
    transactions: summary.transactions.filter((transaction) => customerIds.has(transaction.customerId))
  };
}

async function customerFinanceSummary(customerId) {
  const store = await readFinanceStore();
  const balance = financeBalance(store, customerId);
  return {
    balance: amountFromCents(balance.balanceCents),
    transactions: store.transactions
      .filter((transaction) => transaction.customerId === customerId)
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
      .map(publicFinanceTransaction)
  };
}

async function rechargeCustomerPoints(input, operator) {
  const customerId = String(input.customerId || "").trim();
  const amountCents = centsFromAmount(input.amount);
  const remark = String(input.remark || "").trim();
  if (!remark) throw new Error("充值备注不能为空");
  const auth = await readAuthStore();
  const customer = auth.customers.find((item) => item.id === customerId);
  if (!customer) throw new Error("客户账号不存在");
  return withFinanceLock(async () => {
    const store = await readFinanceStore();
    const balance = financeBalance(store, customer.id);
    const beforeBalanceCents = Number(balance.balanceCents || 0);
    const afterBalanceCents = beforeBalanceCents + amountCents;
    const now = new Date().toISOString();
    const transactionId = `F${Date.now()}${crypto.randomInt(1000, 9999)}`;
    const proof = await saveRechargeProof(transactionId, input.proofImageData);
    const transaction = {
      id: transactionId,
      type: "recharge",
      customerId: customer.id,
      customerUsername: customer.username,
      companyName: customer.companyName,
      amountCents,
      beforeBalanceCents,
      afterBalanceCents,
      remark,
      proofImage: proof.proofImage,
      proofFileName: proof.proofFileName,
      operatorId: operator.id,
      operatorName: operator.employeeName || operator.username,
      operatorRole: operator.accessRole,
      createdAt: now
    };
    balance.balanceCents = afterBalanceCents;
    balance.totalRechargeCents = Number(balance.totalRechargeCents || 0) + amountCents;
    balance.updatedAt = now;
    store.transactions.unshift(transaction);
    await writeFinanceStore(store);
    return {
      customer: {
        id: customer.id,
        username: customer.username,
        companyName: customer.companyName,
        balance: amountFromCents(balance.balanceCents)
      },
      transaction: publicFinanceTransaction(transaction)
    };
  });
}

async function chargeGiftOrderPoints(order, operator) {
  if (!giftOrderInformationComplete(order) || order.status !== "completed") return { charged: false };
  if (!order.bOrderId) throw new Error("赠品订单缺少 B品订单号，无法扣款");
  const recordId = order.recordId || order.id;
  return withFinanceLock(async () => {
    const store = await readFinanceStore();
    const existing = store.transactions.find((transaction) =>
      transaction.type === "gift-debit" && transaction.giftOrderRecordId === recordId
    );
    if (existing) {
      order.pointsCharged = true;
      order.pointsChargedAt = existing.createdAt;
      order.pointsAmount = amountFromCents(Math.abs(existing.amountCents));
      order.financeTransactionId = existing.id;
      return { charged: false, transaction: publicFinanceTransaction(existing) };
    }
    const bOrder = await readJson(path.join(B_ORDER_DIR, `${order.bOrderId}.json`));
    if (!bOrder?.customerId) throw new Error("找不到对应 B品客户，无法扣款");
    const auth = await readAuthStore();
    const customer = auth.customers.find((item) => item.id === bOrder.customerId);
    if (!customer) throw new Error("客户账号不存在，无法扣款");
    const debitCents = centsFromAmount(order.price || 0);
    const balance = financeBalance(store, customer.id);
    const beforeBalanceCents = Number(balance.balanceCents || 0);
    if (beforeBalanceCents < debitCents) {
      throw new Error(`客户积分余额不足，当前 ${amountFromCents(beforeBalanceCents).toFixed(2)}，需要 ${amountFromCents(debitCents).toFixed(2)}`);
    }
    const afterBalanceCents = beforeBalanceCents - debitCents;
    const now = new Date().toISOString();
    const transaction = {
      id: `F${Date.now()}${crypto.randomInt(1000, 9999)}`,
      type: "gift-debit",
      customerId: customer.id,
      customerUsername: customer.username,
      companyName: customer.companyName,
      amountCents: -debitCents,
      beforeBalanceCents,
      afterBalanceCents,
      bOrderId: order.bOrderId,
      giftOrderRecordId: recordId,
      asin: bOrder.asin || "",
      msku: order.msku || "",
      remark: "赠品订单扣款",
      operatorId: operator?.id || "",
      operatorName: operator?.employeeName || operator?.username || "系统",
      operatorRole: operator?.accessRole || "system",
      createdAt: now
    };
    balance.balanceCents = afterBalanceCents;
    balance.totalDebitCents = Number(balance.totalDebitCents || 0) + debitCents;
    balance.updatedAt = now;
    store.transactions.unshift(transaction);
    await writeFinanceStore(store);
    order.pointsCharged = true;
    order.pointsChargedAt = now;
    order.pointsAmount = amountFromCents(debitCents);
    order.financeTransactionId = transaction.id;
    return { charged: true, transaction: publicFinanceTransaction(transaction) };
  });
}

async function readBatch() {
  return await readJson(BATCH_FILE) || null;
}

async function writeBatch(batch) {
  await fsp.mkdir(path.dirname(BATCH_FILE), { recursive: true });
  batch.updatedAt = new Date().toISOString();
  await fsp.writeFile(BATCH_FILE, JSON.stringify(batch, null, 2), "utf8");
  return batch;
}

function recoverStaleBatchItems(batch) {
  if (!batch || !Array.isArray(batch.items)) return false;
  const now = Date.now();
  let changed = false;

  batch.items.forEach((item) => {
    if (item.status !== "processing") return;
    const startedAt = new Date(item.startedAt || 0).getTime();
    if (Number.isFinite(startedAt) && now - startedAt <= BATCH_PROCESSING_TIMEOUT_MS) return;
    item.status = "failed";
    item.message = "采集超过 2 分钟无响应，已自动标记失败";
    item.finishedAt = new Date().toISOString();
    changed = true;
  });

  if (!changed) return false;
  if (!batch.items.some((item) => ["pending", "processing"].includes(item.status))) {
    batch.status = "completed";
  } else if (batch.items.some((item) => item.status === "processing")) {
    batch.status = "running";
  } else {
    batch.status = "ready";
  }
  return true;
}

async function readBatchWithRecovery() {
  const batch = await readBatch();
  if (recoverStaleBatchItems(batch)) return await writeBatch(batch);
  return batch;
}

async function createBatch(input) {
  const skus = [...new Set((input.skus || []).map(safeSku))];
  if (!skus.length) throw new Error("请至少输入一个 SKU");
  if (skus.length > 50) throw new Error("单批最多 50 个 SKU");
  const minDelay = Math.max(5, Math.min(60, Number(input.minDelay) || 8));
  const maxDelay = Math.max(minDelay, Math.min(90, Number(input.maxDelay) || 15));
  return writeBatch({
    id: crypto.randomUUID(),
    status: "ready",
    minDelay,
    maxDelay,
    createdAt: new Date().toISOString(),
    items: skus.map((sku) => ({ sku, status: "pending", message: "" }))
  });
}

async function nextBatchItem() {
  const batch = await readBatchWithRecovery();
  if (!batch || ["stopped", "completed", "paused"].includes(batch.status)) {
    return { batch, item: null };
  }
  const active = batch.items.find((item) => item.status === "processing");
  if (active) return { batch, item: active };
  const item = batch.items.find((entry) => entry.status === "pending");
  if (!item) {
    batch.status = "completed";
    await writeBatch(batch);
    return { batch, item: null };
  }
  item.status = "processing";
  item.startedAt = new Date().toISOString();
  item.message = "正在打开商品页";
  batch.status = "running";
  await writeBatch(batch);
  return { batch, item };
}

async function updateBatchItem(input) {
  const batch = await readBatch();
  if (!batch) throw new Error("批量任务不存在");
  const item = batch.items.find((entry) => entry.sku === safeSku(input.sku));
  if (!item) throw new Error("SKU 不在当前任务中");
  item.status = input.status === "success" ? "success" : "failed";
  item.message = String(input.message || "");
  item.finishedAt = new Date().toISOString();
  if (!batch.items.some((entry) => ["pending", "processing"].includes(entry.status))) {
    batch.status = "completed";
  }
  return writeBatch(batch);
}

async function batchAction(action) {
  const batch = await readBatch();
  if (!batch) throw new Error("批量任务不存在");
  if (action === "stop") {
    batch.status = "stopped";
    batch.items.forEach((item) => {
      if (item.status === "processing") item.status = "pending";
    });
  } else if (action === "retry-failed") {
    batch.items.forEach((item) => {
      if (item.status === "failed") {
        item.status = "pending";
        item.message = "";
      }
    });
    batch.status = "ready";
  } else if (action === "resume") {
    batch.items.forEach((item) => {
      if (item.status === "processing") {
        item.status = "pending";
        item.message = "";
      }
    });
    if (!batch.items.some((item) => item.status === "pending")) {
      throw new Error("没有可继续处理的 SKU，可重试失败项或新建任务");
    }
    batch.status = "ready";
  }
  return writeBatch(batch);
}

async function allProducts() {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  const entries = await fsp.readdir(DATA_DIR, { withFileTypes: true });
  const products = await Promise.all(
    entries.filter((entry) => entry.isDirectory()).map((entry) =>
      readJson(path.join(DATA_DIR, entry.name, "product.json"))
    )
  );
  const normalized = await Promise.all(products.filter(Boolean).map(async (product) => {
    const validImages = [];
    const hashes = new Set();
    for (const image of uniqueImageUrls([product.image, ...(product.images || [])], 6)) {
      if (!image.startsWith("/data/products/")) {
        validImages.push(image);
        continue;
      }
      try {
        const file = path.resolve(ROOT, `.${image.split("?")[0]}`);
        if (!file.startsWith(`${DATA_DIR}${path.sep}`)) continue;
        const buffer = await fsp.readFile(file);
        if (!detectImageExtension(buffer)) continue;
        const hash = crypto.createHash("sha256").update(buffer).digest("hex");
        if (hashes.has(hash)) continue;
        hashes.add(hash);
        validImages.push(image);
      } catch {}
    }
    return {
      ...product,
      msku: makeMsku(product.sku),
      image: validImages[0] || "",
      images: validImages
    };
  }));
  await Promise.all(normalized.map(async (product) => {
    const file = productFile(product.sku);
    const saved = await readJson(file);
    if (saved && (
      saved.msku !== product.msku ||
      saved.image !== product.image ||
      JSON.stringify(saved.images || []) !== JSON.stringify(product.images)
    )) {
      await fsp.writeFile(file, JSON.stringify(product, null, 2), "utf8");
    }
  }));
  return normalized.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

async function createShare(input, publicBaseUrl = "") {
  const ids = [...new Set((input.productIds || []).map(String))];
  if (!ids.length) throw new Error("请至少选择一个商品");
  const products = (await allProducts()).filter((product) => ids.includes(product.id));
  if (!products.length) throw new Error("没有找到可分享的商品");
  const bOrderId = String(input.bOrderId || "").trim();
  if (bOrderId) {
    const bOrder = (await allBOrders()).find((order) => order.id === bOrderId);
    if (!bOrder) throw new Error("关联的 B 品订单不存在");
    const bOrderProductIds = (bOrder.products || [])
      .map((product) => product.productId)
      .concat(bOrder.productId || [])
      .filter(Boolean)
      .sort();
    const shareProductIds = products.map((product) => product.id).sort();
    if (
      bOrderProductIds.length !== shareProductIds.length ||
      !bOrderProductIds.every((id, index) => id === shareProductIds[index])
    ) {
      throw new Error("分享商品与 B 品订单不一致");
    }
  }
  const share = {
    id: crypto.randomUUID().replaceAll("-", "").slice(0, 16),
    bOrderId,
    url: `${publicBaseUrl || `http://${localNetworkAddress()}:${PORT}`}/gift/PLACEHOLDER`,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + SHARE_LIFETIME_MS).toISOString(),
    products: products.map((product) => ({
      id: product.id,
      sku: product.sku,
      title: product.title,
      image: product.image,
      images: product.images || [],
      msku: product.msku,
      price: Number(product.price || 0)
    }))
  };
  share.url = share.url.replace("PLACEHOLDER", share.id);
  await fsp.mkdir(SHARE_DIR, { recursive: true });
  await fsp.writeFile(
    path.join(SHARE_DIR, `${share.id}.json`),
    JSON.stringify(share, null, 2),
    "utf8"
  );
  return share;
}

function bOrderMskuList(order) {
  const manual = normalizeMskuList(order.mskus || order.mskuText || "", { allowEmpty: true });
  if (manual.length) return manual;
  const fromProducts = normalizeMskuList((order.products || []).map((product) => product.msku), { allowEmpty: true });
  if (fromProducts.length) return fromProducts;
  return normalizeMskuList(order.msku || "", { allowEmpty: true });
}

async function bOrderGiftImageProducts(id, user) {
  const visibleOrders = await filterBOrdersForStaff(user);
  const safeId = String(id || "").trim();
  const order = visibleOrders.find((item) => item.id === safeId);
  if (!order) {
    const error = new Error("B 品订单不存在或无权操作");
    error.status = 404;
    throw error;
  }
  const mskus = bOrderMskuList(order).slice(0, 10);
  if (!mskus.length) throw new Error("该订单没有可生成图片的 MSKU");
  const productList = await allProducts();
  const products = mskus.map((msku) => {
    const product = productList.find((item) => String(item.msku || "").toUpperCase() === msku);
    return {
      msku,
      found: Boolean(product),
      sku: product?.sku || "",
      title: product?.title || "",
      image: product?.image || ""
    };
  });
  const missing = products.filter((product) => !product.found || !product.image).map((product) => product.msku);
  if (missing.length) {
    throw new Error(`以下 MSKU 没有找到主图：${missing.join("、")}`);
  }
  return {
    order: {
      id: order.id,
      asin: order.asin || "",
      companyName: order.companyName || "",
      quantity: Number(order.quantity || 0),
      mskus
    },
    products
  };
}

async function readShare(id) {
  const safeId = String(id || "").replace(/[^A-Za-z0-9_-]/g, "");
  if (!safeId) return null;
  const share = await readJson(path.join(SHARE_DIR, `${safeId}.json`));
  if (!share) return null;
  const products = await allProducts();
  share.products = (share.products || []).map((shared) => {
    const current = products.find((product) =>
      product.id === shared.id || product.sku === shared.sku
    );
    const images = [...new Set([
      current?.image,
      ...(current?.images || []),
      shared.image,
      ...(shared.images || [])
    ].filter(Boolean))].slice(0, 6);
    return {
      ...shared,
      image: images[0] || "",
      images,
      msku: current?.msku || shared.msku || "",
      price: Number(current?.price ?? shared.price ?? 0)
    };
  });
  return share;
}

function shareExpiresAt(share) {
  const createdAt = new Date(share?.createdAt).getTime();
  const storedExpiry = new Date(share?.expiresAt).getTime();
  return Number.isFinite(storedExpiry) ? storedExpiry : createdAt + SHARE_LIFETIME_MS;
}

function isShareExpired(share) {
  return !share || !Number.isFinite(shareExpiresAt(share)) || Date.now() >= shareExpiresAt(share);
}

function normalizeAddress(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[，,。.;；、#＃\-_\s]+/g, "");
}

function normalizeGiftCode(value) {
  const code = String(value || "").trim();
  if (!/^[0-9A-Za-z]{10}$/.test(code)) {
    throw new Error("Please enter a valid 10-character invitation code.");
  }
  return code;
}

function normalizeBOrderGiftCodes(order) {
  const seen = new Set();
  return (Array.isArray(order.giftCodes) ? order.giftCodes : [])
    .map((item) => typeof item === "string" ? { code: item } : item)
    .filter(Boolean)
    .map((item) => ({
      code: String(item.code || "").trim(),
      used: Boolean(item.used),
      usedAt: item.usedAt || "",
      sku: item.sku || "",
      recordId: item.recordId || "",
      createdByStaffId: item.createdByStaffId || "",
      createdByStaffName: item.createdByStaffName || "",
      createdByStaffRole: item.createdByStaffRole || "",
      dispatcherStaffId: item.dispatcherStaffId || (item.createdByStaffRole === "dispatcher" ? item.createdByStaffId : ""),
      dispatcherStaffName: item.dispatcherStaffName || (item.createdByStaffRole === "dispatcher" ? item.createdByStaffName : "")
    }))
    .filter((item) => /^[0-9A-Za-z]{10}$/.test(item.code))
    .filter((item) => {
      if (seen.has(item.code)) return false;
      seen.add(item.code);
      return true;
    });
}

function deletedBOrderGiftCodeSet(order) {
  return new Set(
    (Array.isArray(order.deletedGiftCodes) ? order.deletedGiftCodes : [])
      .map((item) => typeof item === "string" ? item : item?.code)
      .map((code) => String(code || "").trim())
      .filter((code) => /^[0-9A-Za-z]{10}$/.test(code))
  );
}

function generateGiftCode(usedCodes) {
  const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  for (let attempt = 0; attempt < 10000; attempt += 1) {
    let code = "";
    const bytes = crypto.randomBytes(10);
    for (const byte of bytes) code += alphabet[byte % alphabet.length];
    if (!usedCodes.has(code)) {
      usedCodes.add(code);
      return code;
    }
  }
  throw new Error("邀请码生成失败，请重试");
}

function syncBOrderGiftCodes(order, usedCodes = new Set()) {
  const normalized = normalizeBOrderGiftCodes(order);
  const localCodes = new Set();
  const nextCodes = [];

  for (const entry of normalized) {
    if (usedCodes.has(entry.code) || localCodes.has(entry.code)) continue;
    localCodes.add(entry.code);
    usedCodes.add(entry.code);
    nextCodes.push(entry);
  }

  const changed = JSON.stringify(order.giftCodes || []) !== JSON.stringify(nextCodes) ||
    order.giftCodeTargetCount !== nextCodes.length;
  order.giftCodes = nextCodes;
  order.giftCodeTargetCount = nextCodes.length;
  return changed;
}

async function bOrderRecords() {
  await fsp.mkdir(B_ORDER_DIR, { recursive: true });
  const entries = await fsp.readdir(B_ORDER_DIR, { withFileTypes: true });
  const records = await Promise.all(
    entries.filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
      .map(async (entry) => {
        const file = path.join(B_ORDER_DIR, entry.name);
        return { file, order: await readJson(file) };
      })
  );
  return records.filter((record) => record.order);
}

async function existingGiftCodeSet(excludeOrderId = "") {
  const usedCodes = new Set();
  for (const { order } of await bOrderRecords()) {
    if (excludeOrderId && order.id === excludeOrderId) continue;
    for (const entry of normalizeBOrderGiftCodes(order)) usedCodes.add(entry.code);
  }
  return usedCodes;
}

async function shareBOrderId(share) {
  if (share.bOrderId) return share.bOrderId;
  const shareProductIds = (share.products || [])
    .map((product) => product.id)
    .filter(Boolean)
    .sort();
  if (!shareProductIds.length) return "";
  const match = (await allBOrders()).find((order) => {
    const orderProductIds = (order.products || [])
      .map((product) => product.productId)
      .concat(order.productId || [])
      .filter(Boolean)
      .sort();
    return orderProductIds.length === shareProductIds.length &&
      orderProductIds.every((id, index) => id === shareProductIds[index]);
  });
  return match?.id || "";
}

async function createGiftOrderUnlocked(input) {
  const share = await readShare(input.shareId);
  if (!share) throw new Error("This gift link does not exist.");
  if (isShareExpired(share)) throw new Error("This gift link has expired after 24 hours.");
  if (!String(input.sku || "").trim()) throw new Error("Please select a gift.");
  const product = share.products.find((item) => item.sku === safeSku(input.sku));
  if (!product) throw new Error("The selected gift is not available through this link.");
  const giftCode = normalizeGiftCode(input.giftCode);
  const now = new Date().toISOString();
  const bOrderId = await shareBOrderId(share);
  if (!bOrderId) throw new Error("This gift link is missing invitation codes.");
  const bOrderFile = path.join(B_ORDER_DIR, `${bOrderId}.json`);
  const bOrder = await readJson(bOrderFile);
  if (!bOrder) throw new Error("This gift link is missing invitation codes.");
  syncBOrderGiftCodes(bOrder, await existingGiftCodeSet(bOrder.id));
  if (deletedBOrderGiftCodeSet(bOrder).has(giftCode)) {
    throw new Error("This invitation code has been deleted and can no longer be used.");
  }
  const giftCodeEntry = bOrder.giftCodes.find((item) => item.code === giftCode);
  if (!giftCodeEntry) throw new Error("The invitation code does not match this gift link.");
  if (giftCodeEntry.used) throw new Error("This invitation code has already been used.");
  const recordId = crypto.randomUUID().replaceAll("-", "");
  giftCodeEntry.used = true;
  giftCodeEntry.usedAt = now;
  giftCodeEntry.sku = product.sku;
  giftCodeEntry.recordId = recordId;
  const order = {
    id: bOrderId || share.id,
    recordId,
    bOrderId,
    companyName: bOrder?.companyName || share.companyName || "",
    shareId: share.id,
    sku: product.sku,
    title: product.title,
    image: product.image,
    msku: product.msku || "",
    price: Number(product.price || 0),
    amazonOrderNumber: "",
    trackingNumber: "",
    channel: "",
    principalStatus: "unpaid",
    giftCode,
    giftCodeCreatedByStaffId: giftCodeEntry.createdByStaffId || "",
    giftCodeCreatedByStaffName: giftCodeEntry.createdByStaffName || "",
    giftCodeCreatedByStaffRole: giftCodeEntry.createdByStaffRole || "",
    dispatcherStaffId: giftCodeEntry.dispatcherStaffId || "",
    dispatcherStaffName: giftCodeEntry.dispatcherStaffName || "",
    recipient: "",
    shippingAddress: "",
    addressKey: "",
    phone: "",
    status: "pending",
    createdAt: now,
    updatedAt: now
  };
  await fsp.mkdir(ORDER_DIR, { recursive: true });
  await fsp.writeFile(
    path.join(ORDER_DIR, `${recordId}.json`),
    JSON.stringify(order, null, 2),
    "utf8"
  );
  await fsp.writeFile(bOrderFile, JSON.stringify(bOrder, null, 2), "utf8");
  return order;
}

async function createGiftOrder(input) {
  const task = giftClaimQueue.then(() => createGiftOrderUnlocked(input));
  giftClaimQueue = task.catch(() => {});
  return task;
}

async function createGiftOrderFromBOrderMsku(id, input, operator) {
  const safeId = String(id || "").replace(/[^A-Za-z0-9_-]/g, "");
  const visibleOrders = await filterBOrdersForStaff(operator);
  if (!visibleOrders.some((order) => order.id === safeId)) {
    const error = new Error("B 品订单不存在或无权操作");
    error.status = 403;
    throw error;
  }
  const file = path.join(B_ORDER_DIR, `${safeId}.json`);
  const bOrder = await readJson(file);
  if (!bOrder) throw new Error("B 品订单不存在");
  const msku = normalizeMskuList(input.msku, { max: 1 })[0];
  const allowedMskus = new Set(bOrderMskuList(bOrder));
  if (!allowedMskus.has(msku)) throw new Error("请选择当前 B 品订单里的 MSKU");

  const existingOrders = (await allGiftOrders()).filter((order) => order.bOrderId === safeId || order.id === safeId);
  const quantity = Number(bOrder.quantity || 0);
  if (Number.isInteger(quantity) && quantity > 0 && existingOrders.length >= quantity) {
    throw new Error("赠品订单数量不能超过 B 品订单数量");
  }

  const productList = await allProducts();
  const orderProduct = (bOrder.products || []).find((item) => item.msku === msku);
  const product = productList.find((item) =>
    item.msku === msku ||
    (orderProduct?.productId && item.id === orderProduct.productId)
  );
  if (!product) throw new Error(`产品列表里没有找到 ${msku}`);
  if (!product.image) throw new Error(`${msku} 没有主图，不能生成赠品订单`);

  const now = new Date().toISOString();
  const recordId = crypto.randomUUID().replaceAll("-", "");
  const creatorStaffId = operator?.id || "";
  const creatorStaffName = operator?.employeeName || operator?.username || "";
  const creatorStaffRole = operator?.accessRole || "";
  const dispatcherStaffId = creatorStaffRole === "dispatcher" ? creatorStaffId : "";
  const dispatcherStaffName = creatorStaffName;
  const order = {
    id: safeId,
    recordId,
    bOrderId: safeId,
    companyName: bOrder.companyName || "",
    shareId: "",
    sku: product.sku,
    title: product.title || orderProduct?.title || "",
    image: product.image,
    msku,
    price: Number(product.price || 0),
    asin: bOrder.asin || "",
    orderImage: bOrder.image || "",
    amazonOrderNumber: "",
    trackingNumber: "",
    channel: "",
    principalStatus: "unpaid",
    giftCode: "",
    giftCodeCreatedByStaffId: "",
    giftCodeCreatedByStaffName: "",
    giftCodeCreatedByStaffRole: "",
    giftOrderCreatedByStaffId: creatorStaffId,
    giftOrderCreatedByStaffName: creatorStaffName,
    giftOrderCreatedByStaffRole: creatorStaffRole,
    dispatcherStaffId,
    dispatcherStaffName,
    recipient: "",
    shippingAddress: "",
    addressKey: "",
    phone: "",
    status: "pending",
    createdAt: now,
    updatedAt: now
  };
  await fsp.mkdir(ORDER_DIR, { recursive: true });
  await fsp.writeFile(
    path.join(ORDER_DIR, `${recordId}.json`),
    JSON.stringify(order, null, 2),
    "utf8"
  );
  bOrder.updatedAt = now;
  await fsp.writeFile(file, JSON.stringify(bOrder, null, 2), "utf8");
  return order;
}

async function allGiftOrders() {
  await fsp.mkdir(ORDER_DIR, { recursive: true });
  const entries = await fsp.readdir(ORDER_DIR, { withFileTypes: true });
  const orders = await Promise.all(
    entries.filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
      .map((entry) => readJson(path.join(ORDER_DIR, entry.name)))
  );
  const products = await allProducts();
  const bOrderMap = new Map((await allBOrders()).map((order) => [order.id, order]));
  const giftCreateLogMap = new Map(
    (await readAuditLogs())
      .filter((log) => log.action === "b_order.gift_order.create")
      .map((log) => [
        String(log.targetId || log.detail?.giftOrderRecordId || ""),
        {
          id: log.detail?.dispatcherStaffId || log.operatorId || "",
          name: log.detail?.dispatcherStaffName || log.operatorName || "",
          role: log.operatorRole || ""
        }
      ])
      .filter(([recordId, creator]) => recordId && creator.name)
  );
  return orders.filter(Boolean).map((order) => {
    const product = products.find((item) => item.sku === order.sku);
    const bOrder = bOrderMap.get(order.bOrderId || order.id);
    const creator = giftCreateLogMap.get(order.recordId || "");
    const creatorName = order.giftOrderCreatedByStaffName || creator?.name || "";
    return {
      ...order,
      asin: order.asin || bOrder?.asin || "",
      orderImage: order.orderImage || bOrder?.image || "",
      msku: order.msku || product?.msku || "",
      giftOrderCreatedByStaffId: order.giftOrderCreatedByStaffId || creator?.id || "",
      giftOrderCreatedByStaffName: creatorName,
      giftOrderCreatedByStaffRole: order.giftOrderCreatedByStaffRole || creator?.role || "",
      dispatcherStaffName: order.dispatcherStaffName || creatorName,
      price: Number(order.price ?? product?.price ?? 0),
      trackingNumber: order.trackingNumber || "",
      channel: order.channel || "",
      principalStatus: order.principalStatus === "paid" ? "paid" : "unpaid"
    };
  }).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function buildCustomerOrderRows(bOrders, giftOrders, customerId) {
  const customerOrders = bOrders
    .filter((order) => order.customerId === customerId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return customerOrders.flatMap((bOrder) => {
    const claims = giftOrders
      .filter((order) => order.bOrderId === bOrder.id || order.id === bOrder.id)
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    return Array.from({ length: Number(bOrder.quantity || 0) }, (_, index) => {
      const claim = claims[index];
      return {
        recordId: claim?.recordId || "",
        orderId: bOrder.id,
        unitNumber: index + 1,
        asin: bOrder.asin || "",
        orderImage: bOrder.image || "",
        hasGiftData: Boolean(claim),
        amazonOrderNumber: claim?.amazonOrderNumber || "",
        productImage: claim?.image || "",
        msku: claim?.msku || "",
        price: Number(claim?.price || 0),
        trackingNumber: claim?.trackingNumber || "",
        channel: claim?.channel || "",
        recipient: claim?.recipient || "",
        shippingAddress: claim?.shippingAddress || "",
        phone: claim?.phone || "",
        status: claim?.status || "",
        principalStatus: claim?.principalStatus === "paid" ? "paid" : "unpaid",
        pointsCharged: Boolean(claim?.pointsCharged)
      };
    });
  });
}

async function customerOrderRows(customerId) {
  return buildCustomerOrderRows(await allBOrders(), await allGiftOrders(), customerId);
}

function staffCanEditGiftOrder(body) {
  const keys = Object.keys(body);
  return keys.length > 0 && keys.every((key) =>
    key === "amazonOrderNumber" ||
    key === "trackingNumber" ||
    key === "channel" ||
    (key === "status" && body.status === "completed")
  );
}

function dispatcherCanSeeGiftOrder(order, user) {
  if (user.accessRole !== "dispatcher") return true;
  if (order.dispatcherStaffId) return order.dispatcherStaffId === user.id;
  return order.status !== "completed" || order.dispatcherStaffId === user.id;
}

function giftOrderBatchSummary(orders, ids, action) {
  const selectedIds = new Set(ids);
  const targets = orders.filter((order) => {
    if (!selectedIds.has(order.recordId || order.id)) return false;
    return order.status !== "completed";
  });
  return {
    targets,
    count: targets.length,
    amount: targets.reduce((total, order) => total + Number(order.price || 0), 0)
  };
}

function giftOrderInformationComplete(order) {
  return ["amazonOrderNumber", "trackingNumber", "channel"]
    .every((field) => String(order[field] || "").trim());
}

function validateAmazonOrderNumber(value) {
  const amazonOrderNumber = String(value || "").trim();
  if (!amazonOrderNumber) return "";
  if (!/^\d{3}-\d{7}-\d{7}$/.test(amazonOrderNumber)) {
    throw new Error("亚马逊订单号格式必须为 113-0360122-1750607");
  }
  return amazonOrderNumber;
}

async function findGiftOrderFile(id) {
  const safeId = String(id || "").replace(/[^A-Za-z0-9_-]/g, "");
  let file = path.join(ORDER_DIR, `${safeId}.json`);
  let order = await readJson(file);
  if (!order) {
    const entries = await fsp.readdir(ORDER_DIR, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
      const candidateFile = path.join(ORDER_DIR, entry.name);
      const candidate = await readJson(candidateFile);
      if (candidate?.recordId === safeId) {
        file = candidateFile;
        order = candidate;
        break;
      }
    }
  }
  if (!order) throw new Error("订单不存在");
  return { file, order };
}

async function updateGiftOrder(id, input, operator = null) {
  const { file, order } = await findGiftOrderFile(id);
  if (Object.hasOwn(input, "recipient")) {
    const recipient = String(input.recipient || "").trim();
    if (!recipient) throw new Error("收货人不能为空");
    order.recipient = recipient;
  }
  if (Object.hasOwn(input, "shippingAddress")) {
    const shippingAddress = String(input.shippingAddress || "").trim();
    if (!shippingAddress) throw new Error("收货地址不能为空");
    const addressKey = normalizeAddress(shippingAddress);
    order.shippingAddress = shippingAddress;
    order.addressKey = addressKey;
  }
  if (Object.hasOwn(input, "phone")) {
    const phone = String(input.phone || "").trim();
    if (!phone) throw new Error("联系电话不能为空");
    order.phone = phone;
  }
  if (Object.hasOwn(input, "status")) {
    order.status = input.status === "completed" ? "completed" : "pending";
  }
  if (Object.hasOwn(input, "amazonOrderNumber")) {
    order.amazonOrderNumber = validateAmazonOrderNumber(input.amazonOrderNumber);
  }
  if (Object.hasOwn(input, "trackingNumber")) {
    order.trackingNumber = String(input.trackingNumber || "").trim().slice(0, 100);
  }
  if (Object.hasOwn(input, "channel")) {
    order.channel = String(input.channel || "").trim().slice(0, 100);
  }
  if (Object.hasOwn(input, "principalStatus")) {
    order.principalStatus = input.principalStatus === "paid" ? "paid" : "unpaid";
  }
  if (giftOrderInformationComplete(order)) {
    order.status = "completed";
  }
  if (operator?.accessRole === "dispatcher" && order.status === "completed") {
    order.dispatcherStaffId = operator.id;
    order.dispatcherStaffName = operator.employeeName || operator.username || "";
    order.dispatchedAt = order.dispatchedAt || new Date().toISOString();
  }
  await chargeGiftOrderPoints(order, operator);
  order.updatedAt = new Date().toISOString();
  await fsp.writeFile(file, JSON.stringify(order, null, 2), "utf8");
  return order;
}

async function updateCustomerGiftOrder(id, customerId, input) {
  const { order } = await findGiftOrderFile(id);
  if (!order.bOrderId) throw new Error("该订单暂不支持修改");
  const bOrder = await readJson(path.join(B_ORDER_DIR, `${order.bOrderId}.json`));
  if (!bOrder || bOrder.customerId !== customerId) throw new Error("订单不存在或无权修改");
  const allowed = {};
  for (const field of ["recipient", "shippingAddress", "phone"]) {
    if (Object.hasOwn(input, field)) allowed[field] = input[field];
  }
  if (!Object.keys(allowed).length) throw new Error("没有可修改的字段");
  return updateGiftOrder(id, allowed, null);
}

async function deleteGiftOrder(id) {
  const { file, order } = await findGiftOrderFile(id);
  await fsp.rm(file, { force: true });
  return order;
}

async function addBOrderGiftCode(id, operator = null) {
  const safeId = String(id || "").replace(/[^A-Za-z0-9_-]/g, "");
  const file = path.join(B_ORDER_DIR, `${safeId}.json`);
  const order = await readJson(file);
  if (!order) throw new Error("B 品订单不存在");
  syncBOrderGiftCodes(order, await existingGiftCodeSet(order.id));
  const quantity = Number(order.quantity || 0);
  const maxCount = Number.isInteger(quantity) && quantity > 0 ? quantity : 0;
  const currentCodes = normalizeBOrderGiftCodes(order);
  if (maxCount > 0 && currentCodes.length >= maxCount) {
    throw new Error("邀请码数量不能超过订单数量。如需新增，请先删除一个旧邀请码。");
  }
  const usedCodes = await existingGiftCodeSet(order.id);
  for (const entry of currentCodes) usedCodes.add(entry.code);
  const code = generateGiftCode(usedCodes);
  const createdByStaffId = operator?.id || "";
  const createdByStaffName = operator?.employeeName || operator?.username || "";
  const createdByStaffRole = operator?.accessRole || "";
  order.giftCodes = [...currentCodes, {
    code,
    used: false,
    usedAt: "",
    sku: "",
    recordId: "",
    createdByStaffId,
    createdByStaffName,
    createdByStaffRole,
    dispatcherStaffId: createdByStaffRole === "dispatcher" ? createdByStaffId : "",
    dispatcherStaffName: createdByStaffRole === "dispatcher" ? createdByStaffName : ""
  }];
  order.giftCodeTargetCount = order.giftCodes.length;
  order.updatedAt = new Date().toISOString();
  await fsp.writeFile(file, JSON.stringify(order, null, 2), "utf8");
  return { order, code };
}

async function deleteBOrderGiftCode(id, code) {
  const safeId = String(id || "").replace(/[^A-Za-z0-9_-]/g, "");
  const giftCode = String(code || "").trim();
  const file = path.join(B_ORDER_DIR, `${safeId}.json`);
  const order = await readJson(file);
  if (!order) throw new Error("B 品订单不存在");
  const codes = normalizeBOrderGiftCodes(order);
  const target = codes.find((item) => item.code === giftCode);
  if (!target) throw new Error("邀请码不存在");
  const deletedGiftOrders = [];
  const idsToDelete = new Set([target.recordId].filter(Boolean));
  const existingOrders = await allGiftOrders();
  for (const giftOrder of existingOrders) {
    if (giftOrder.bOrderId === safeId && giftOrder.giftCode === giftCode) {
      idsToDelete.add(giftOrder.recordId || giftOrder.id);
    }
  }
  for (const orderId of idsToDelete) {
    try {
      deletedGiftOrders.push(await deleteGiftOrder(orderId));
    } catch (error) {
      if (error.message !== "订单不存在") throw error;
    }
  }
  order.giftCodes = codes.filter((item) => item.code !== giftCode);
  order.deletedGiftCodes = [
    ...(Array.isArray(order.deletedGiftCodes) ? order.deletedGiftCodes : []),
    {
      code: giftCode,
      deletedAt: new Date().toISOString(),
      wasUsed: Boolean(target.used),
      recordId: target.recordId || ""
    }
  ].filter((item, index, list) =>
    list.findIndex((entry) => String(entry.code || "") === String(item.code || "")) === index
  );
  order.giftCodeTargetCount = order.giftCodes.length;
  order.updatedAt = new Date().toISOString();
  await fsp.writeFile(file, JSON.stringify(order, null, 2), "utf8");
  return { order, code: giftCode, deletedGiftOrders };
}

async function batchUpdateGiftOrders(input, operator = null) {
  const ids = [...new Set((input.ids || []).map((id) =>
    String(id || "").replace(/[^A-Za-z0-9_-]/g, "")
  ).filter(Boolean))];
  if (!ids.length) throw new Error("请至少选择一条订单");
  if (ids.length > 500) throw new Error("单次最多操作 500 条订单");
  const action = String(input.action || "");
  if (action !== "complete") throw new Error("批量操作类型无效");
  const hydratedOrders = await allGiftOrders();
  const summary = giftOrderBatchSummary(hydratedOrders, ids, action);
  let updatedCount = 0;
  let chargedCount = 0;
  const failed = [];
  for (const id of ids) {
    try {
      const { file, order } = await findGiftOrderFile(id);
      let changed = false;
      if (action === "complete" && order.status !== "completed") {
        if (!giftOrderInformationComplete(order)) {
          throw new Error("亚马逊订单号、物流单号、渠道填写完整后才能标记已处理");
        }
        order.status = "completed";
        const charge = await chargeGiftOrderPoints(order, operator);
        if (charge.charged) chargedCount += 1;
        updatedCount += 1;
        changed = true;
      }
      if (!changed) continue;
      order.updatedAt = new Date().toISOString();
      await fsp.writeFile(file, JSON.stringify(order, null, 2), "utf8");
    } catch (error) {
      failed.push({ id, error: error.message });
    }
  }
  return { action, updatedCount, chargedCount, failed, amount: summary.amount };
}

async function generateBOrderId() {
  await fsp.mkdir(B_ORDER_DIR, { recursive: true });
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const id = `B${crypto.randomInt(0, 1_000_000_000).toString().padStart(9, "0")}`;
    try {
      await fsp.access(path.join(B_ORDER_DIR, `${id}.json`));
    } catch {
      return id;
    }
  }
  throw new Error("订单号生成失败，请重试");
}

function decodeImageData(imageData) {
  const match = String(imageData || "").match(
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/
  );
  if (!match) throw new Error("上传图片格式不支持");
  const buffer = Buffer.from(match[2], "base64");
  if (!buffer.length || buffer.length > 5 * 1024 * 1024) {
    throw new Error("上传图片大小必须在 5MB 以内");
  }
  return {
    buffer,
    extension: match[1] === "jpeg" ? "jpg" : match[1]
  };
}

function validateExternalImageUrl(value) {
  const imageUrl = String(value || "").trim();
  if (!imageUrl) return "";
  if (imageUrl.length > 2000) throw new Error("图片链接不能超过 2000 个字符");
  let parsed;
  try {
    parsed = new URL(imageUrl);
  } catch {
    throw new Error("请输入正确的图片链接");
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("图片链接必须以 http:// 或 https:// 开头");
  }
  return parsed.href;
}

function validateBOrderReviews(input) {
  if (!Array.isArray(input.reviews) || input.reviews.length < 1 || input.reviews.length > 500) {
    throw new Error("评论数量必须是 1–500 条");
  }
  return input.reviews.map((review, index) => {
    const title = String(review?.title || "").trim();
    const content = String(review?.content || "").trim();
    if (!title || !content) throw new Error(`第 ${index + 1} 条评论的标题和内容不能为空`);
    if (title.length > 200) throw new Error(`第 ${index + 1} 条评论标题不能超过 200 个字符`);
    if (content.length > 5000) throw new Error(`第 ${index + 1} 条评论内容不能超过 5000 个字符`);
    return {
      title,
      content,
      used: Boolean(review?.used),
      usedAt: review?.used ? String(review.usedAt || "") : "",
      usedByStaffId: review?.used ? String(review.usedByStaffId || "") : "",
      usedByStaffName: review?.used ? String(review.usedByStaffName || "") : ""
    };
  });
}

async function createBOrder(input, customer) {
  const products = await allProducts();
  const product = products.find((item) => item.id === String(input.productId || ""));
  if (!product) throw new Error("所选产品不存在");
  const asin = String(input.asin || "").trim().toUpperCase();
  if (!/^[A-Z0-9]{5,20}$/.test(asin)) throw new Error("请输入正确的 ASIN");
  const quantity = Number(input.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100000) {
    throw new Error("下单数量必须是 1–100000 的整数");
  }
  const reviews = validateBOrderReviews(input);
  const externalImage = input.imageData ? "" : validateExternalImageUrl(input.imageUrl);

  const id = await generateBOrderId();
  const directory = path.join(B_ORDER_DIR, id);
  await fsp.mkdir(directory, { recursive: true });
  let image = "";
  if (input.imageData) {
    const decoded = decodeImageData(input.imageData);
    const filename = `main.${decoded.extension}`;
    await fsp.writeFile(path.join(directory, filename), decoded.buffer);
    image = `/data/b-orders/${id}/${filename}`;
  } else {
    image = externalImage;
  }
  const now = new Date().toISOString();
  const order = {
    id,
    asin,
    image,
    quantity,
    reviews,
    customerId: customer.id,
    customerUsername: customer.username,
    companyName: customer.companyName,
	    productId: product.id,
	    msku: product.msku,
	    mskus: [product.msku].filter(Boolean),
	    giftCodes: [],
    giftCodeTargetCount: 0,
    createdAt: now,
    updatedAt: now
  };
  await fsp.writeFile(
    path.join(B_ORDER_DIR, `${id}.json`),
    JSON.stringify(order, null, 2),
    "utf8"
  );
  return order;
}

async function createBOrders(input, customer) {
  const productIds = [...new Set((input.productIds || []).map(String))];
  if (!productIds.length) throw new Error("请至少选择一个产品");
  if (productIds.length > 10) throw new Error("一次最多选择 10 个产品");
  const products = await allProducts();
  const selected = productIds.map((id) => products.find((product) => product.id === id));
  if (selected.some((product) => !product)) throw new Error("部分所选产品不存在");
  const asin = String(input.asin || "").trim().toUpperCase();
  if (!/^[A-Z0-9]{5,20}$/.test(asin)) throw new Error("请输入正确的 ASIN");
  const quantity = Number(input.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100000) {
    throw new Error("下单数量必须是 1–100000 的整数");
  }
  const reviews = validateBOrderReviews(input);
  const externalImage = input.imageData ? "" : validateExternalImageUrl(input.imageUrl);

  const id = await generateBOrderId();
  const directory = path.join(B_ORDER_DIR, id);
  await fsp.mkdir(directory, { recursive: true });
  let image = "";
  if (input.imageData) {
    const decoded = decodeImageData(input.imageData);
    const filename = `main.${decoded.extension}`;
    await fsp.writeFile(path.join(directory, filename), decoded.buffer);
    image = `/data/b-orders/${id}/${filename}`;
  } else {
    image = externalImage;
  }
  const now = new Date().toISOString();
  const order = {
    id,
    asin,
    image,
    quantity,
    reviews,
    customerId: customer.id,
    customerUsername: customer.username,
    companyName: customer.companyName,
	    productCount: selected.length,
	    mskus: selected.map((product) => product.msku).filter(Boolean).slice(0, 10),
	    products: selected.map((product) => ({
      productId: product.id,
      msku: product.msku,
      title: product.title
    })),
    giftCodes: [],
    giftCodeTargetCount: 0,
    createdAt: now,
    updatedAt: now
  };
  await fsp.writeFile(
    path.join(B_ORDER_DIR, `${id}.json`),
    JSON.stringify(order, null, 2),
    "utf8"
  );
  return order;
}

async function allBOrders() {
  const records = await bOrderRecords();
  const usedCodes = new Set();
  const orders = [];
  for (const { file, order } of records.sort((a, b) => new Date(a.order.createdAt) - new Date(b.order.createdAt))) {
    const changed = syncBOrderGiftCodes(order, usedCodes);
    if (changed) await fsp.writeFile(file, JSON.stringify(order, null, 2), "utf8");
    orders.push(order);
  }
  return orders.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

async function staffCustomerIds(user) {
  if (user.accessRole !== "service") return null;
  const store = await readAuthStore();
  return new Set(
    store.customers
      .filter((customer) => customer.serviceStaffId === user.id)
      .map((customer) => customer.id)
  );
}

async function filterBOrdersForStaff(user, orders = null) {
  requireOrderAccess(user);
  const list = orders || await allBOrders();
  const customerIds = await staffCustomerIds(user);
  if (!customerIds) return list;
  return list.filter((order) => customerIds.has(order.customerId));
}

async function filterGiftOrdersForStaff(user, orders = null) {
  requireOrderAccess(user);
  const list = orders || await allGiftOrders();
  if (user.accessRole === "dispatcher") {
    return list.filter((order) => dispatcherCanSeeGiftOrder(order, user));
  }
  const visibleBOrders = await filterBOrdersForStaff(user);
  const visibleBOrderIds = new Set(visibleBOrders.map((order) => order.id));
  if (user.accessRole !== "service") return list;
  return list.filter((order) => visibleBOrderIds.has(order.bOrderId || order.id));
}

async function requireVisibleGiftOrder(user, id) {
  const visible = await filterGiftOrdersForStaff(user);
  const safeId = String(id || "");
  if (!visible.some((order) => (order.recordId || order.id) === safeId)) {
    const error = new Error("订单不存在或无权操作");
    error.status = 403;
    throw error;
  }
}

async function updateBOrder(id, input) {
  const safeId = String(id || "").replace(/[^A-Za-z0-9_-]/g, "");
  const file = path.join(B_ORDER_DIR, `${safeId}.json`);
  const order = await readJson(file);
  if (!order) throw new Error("B 品订单不存在");
  if (Object.hasOwn(input, "asin")) {
    const asin = String(input.asin || "").trim().toUpperCase();
    if (!/^[A-Z0-9]{5,20}$/.test(asin)) throw new Error("请输入正确的 ASIN");
    order.asin = asin;
  }
  if (Object.hasOwn(input, "quantity")) {
    const quantity = Number(input.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100000) {
      throw new Error("下单数量必须是 1–100000 的整数");
    }
    order.quantity = quantity;
  }
  if (Object.hasOwn(input, "companyName")) {
    const companyName = String(input.companyName || "").trim();
    if (!companyName) throw new Error("公司名不能为空");
    order.companyName = companyName;
  }
  if (Object.hasOwn(input, "mskus") || Object.hasOwn(input, "mskuText")) {
    order.mskus = normalizeMskuList(input.mskus ?? input.mskuText, { allowEmpty: true });
    order.mskuText = order.mskus.join("、");
    order.msku = order.mskus[0] || "";
  }
  syncBOrderGiftCodes(order, await existingGiftCodeSet(order.id));
  order.updatedAt = new Date().toISOString();
  await fsp.writeFile(file, JSON.stringify(order, null, 2), "utf8");
  return order;
}

async function updateBOrderReviewUsed(id, reviewIndex, used, user) {
  const safeId = String(id || "").replace(/[^A-Za-z0-9_-]/g, "");
  const visibleOrders = await filterBOrdersForStaff(user);
  if (!visibleOrders.some((order) => order.id === safeId)) {
    const error = new Error("B 品订单不存在或无权操作");
    error.status = 403;
    throw error;
  }
  const file = path.join(B_ORDER_DIR, `${safeId}.json`);
  const order = await readJson(file);
  if (!order) throw new Error("B 品订单不存在");
  if (!Array.isArray(order.reviews)) order.reviews = [];
  const index = Number(reviewIndex);
  if (!Number.isInteger(index) || index < 0 || index >= order.reviews.length) {
    throw new Error("评论不存在");
  }
  const review = order.reviews[index] || {};
  review.used = Boolean(used);
  review.usedAt = review.used ? new Date().toISOString() : "";
  review.usedByStaffId = review.used ? String(user.id || "") : "";
  review.usedByStaffUsername = review.used ? String(user.username || "") : "";
  review.usedByStaffName = review.used ? String(user.employeeName || user.username || "") : "";
  order.reviews[index] = review;
  order.updatedAt = new Date().toISOString();
  await fsp.writeFile(file, JSON.stringify(order, null, 2), "utf8");
  return order;
}

async function deleteBOrder(id) {
  const safeId = String(id || "").replace(/[^A-Za-z0-9_-]/g, "");
  const file = path.join(B_ORDER_DIR, `${safeId}.json`);
  const order = await readJson(file);
  if (!order) throw new Error("B 品订单不存在");
  await fsp.rm(file, { force: true });
  await fsp.rm(path.join(B_ORDER_DIR, safeId), { recursive: true, force: true });
  try {
    const shares = await fsp.readdir(SHARE_DIR, { withFileTypes: true });
    await Promise.all(shares
      .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
      .map(async (entry) => {
        const shareFile = path.join(SHARE_DIR, entry.name);
        const share = await readJson(shareFile);
        if (share?.bOrderId === safeId) await fsp.rm(shareFile, { force: true });
      }));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  return order;
}

function hdWalmartImageUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    const hostname = parsed.hostname.toLowerCase();
    if (hostname === "walmartimages.com" || hostname.endsWith(".walmartimages.com")) {
      parsed.searchParams.set("odnHeight", "2000");
      parsed.searchParams.set("odnWidth", "2000");
      parsed.searchParams.set("odnBg", "FFFFFF");
      parsed.searchParams.delete("odnDynImageQuality");
      parsed.searchParams.delete("odnQuality");
      return parsed.href;
    }
  } catch {}
  return raw;
}

function imageIdentityKey(value) {
  try {
    const parsed = new URL(value, "http://local.invalid");
    ["odnHeight", "odnWidth", "odnBg", "odnDynImageQuality", "odnQuality"]
      .forEach((param) => parsed.searchParams.delete(param));
    return `${parsed.hostname}${parsed.pathname}?${parsed.searchParams.toString()}`.toLowerCase();
  } catch {
    return String(value || "").toLowerCase();
  }
}

function uniqueImageUrls(values, limit = 24) {
  const seen = new Set();
  const images = [];
  for (const value of values || []) {
    const url = hdWalmartImageUrl(value);
    if (!url) continue;
    const key = imageIdentityKey(url);
    if (seen.has(key)) continue;
    seen.add(key);
    images.push(url);
    if (images.length === limit) break;
  }
  return images;
}

function detectImageExtension(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return "";
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return ".jpg";
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return ".png";
  }
  if (buffer.subarray(0, 6).toString("ascii") === "GIF87a" ||
      buffer.subarray(0, 6).toString("ascii") === "GIF89a") return ".gif";
  if (buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP") return ".webp";
  return "";
}

function imageDownloadResult(candidateCount) {
  return {
    images: [],
    stats: {
      candidates: candidateCount,
      attempted: 0,
      success: 0,
      failed: 0,
      duplicates: 0
    }
  };
}

async function writeProduct(input, options = {}) {
  const sku = safeSku(input.sku);
  const existing = await readJson(productFile(sku));
  if (existing && options.skipIfExists) {
    return {
      ...existing,
      duplicateSkipped: true,
      duplicateMessage: "SKU 已存在，已跳过保存"
    };
  }
  const now = new Date().toISOString();
  const requestedImages = Array.isArray(input.images)
    ? input.images
    : (existing?.images || []);
  const images = uniqueImageUrls([input.image, ...requestedImages], 6);
  const product = {
    id: String(input.id || existing?.id || crypto.randomUUID()),
    sku,
    msku: makeMsku(sku),
    title: removeWalmartSource(input.title),
    category: String(input.category ?? existing?.category ?? "").trim().slice(0, 100),
    price: Number(input.price || 0),
    image: images[0] || "",
    images,
    imageStats: input.imageStats || existing?.imageStats || {
      candidates: images.length,
      attempted: images.length,
      success: images.length,
      failed: 0,
      duplicates: 0
    },
    description: removeWalmartSource(input.description, { description: true }),
    stockStatus: String(input.stockStatus || existing?.stockStatus || "有货").trim() === "缺货" ? "缺货" : "有货",
    sourceUrl: String(input.sourceUrl || `https://www.walmart.com/ip/${sku}`),
    createdAt: String(input.createdAt || existing?.createdAt || now),
    updatedAt: now
  };
  await fsp.mkdir(productDir(sku), { recursive: true });
  await fsp.writeFile(productFile(sku), JSON.stringify(product, null, 2), "utf8");
  return product;
}

async function updateProductStockStatus(sku, stockStatus) {
  const safe = safeSku(sku);
  const existing = await readJson(productFile(safe));
  if (!existing) throw new Error("商品不存在");
  const nextStatus = String(stockStatus || "").trim() === "缺货" ? "缺货" : "有货";
  const product = {
    ...existing,
    sku: safe,
    msku: makeMsku(safe),
    stockStatus: nextStatus,
    updatedAt: new Date().toISOString()
  };
  await fsp.writeFile(productFile(safe), JSON.stringify(product, null, 2), "utf8");
  return product;
}

function firstValue(...values) {
  return values.find((value) => value !== undefined && value !== null && value !== "");
}

async function extractPageData(page, sku, sourceUrl) {
  return page.evaluate(({ sku, sourceUrl }) => {
    const scripts = [...document.querySelectorAll('script[type="application/ld+json"]')];
    const products = [];
    const walk = (value) => {
      if (!value) return;
      if (Array.isArray(value)) return value.forEach(walk);
      if (typeof value !== "object") return;
      const type = value["@type"];
      if (type === "Product" || Array.isArray(type) && type.includes("Product")) {
        products.push(value);
      }
      Object.values(value).forEach(walk);
    };
    scripts.forEach((script) => {
      try { walk(JSON.parse(script.textContent)); } catch {}
    });

    const ld = products[0] || {};
    const offers = Array.isArray(ld.offers) ? ld.offers[0] : ld.offers || {};
    const meta = (key) =>
      document.querySelector(`meta[property="${key}"], meta[name="${key}"]`)?.content || "";
    const text = (selectors) => {
      for (const selector of selectors) {
        const value = document.querySelector(selector)?.textContent?.trim();
        if (value) return value;
      }
      return "";
    };
    const attrList = (selectors) => {
      const values = [];
      selectors.forEach((selector) => {
        document.querySelectorAll(selector).forEach((element) => {
          const url = element.currentSrc || element.src || element.getAttribute("content");
          if (url?.startsWith("http")) values.push(url);
          String(element.getAttribute("srcset") || "")
            .split(",")
            .map((entry) => {
              const [candidate, descriptor = ""] = entry.trim().split(/\s+/);
              const score = descriptor.endsWith("w")
                ? Number.parseInt(descriptor, 10)
                : descriptor.endsWith("x")
                  ? Number.parseFloat(descriptor) * 1000
                  : 0;
              return { candidate, score };
            })
            .filter((entry) => entry.candidate?.startsWith("http"))
            .sort((a, b) => b.score - a.score)
            .forEach((entry) => values.push(entry.candidate));
        });
      });
      return [...new Set(values)];
    };
    const ldImages = Array.isArray(ld.image) ? ld.image : ld.image ? [ld.image] : [];
    const pageImages = attrList([
      'img[data-testid="hero-image"]',
      'img[data-testid*="media-thumbnail"]',
      '[data-testid*="media-thumbnail"] img',
      'meta[property="og:image"]'
    ]);
    const priceText = String(
      offers.price ||
      text(['[itemprop="price"]', '[data-testid="price-wrap"] span', '[data-automation-id="product-price"]'])
    );

    return {
      sku,
      sourceUrl,
      title: ld.name || meta("og:title") || text(["h1"]),
      price: Number(priceText.replace(/[^0-9.]/g, "")) || 0,
      description: ld.description || meta("description") || meta("og:description") ||
        text(['[data-testid="product-description"]', '[data-automation-id="product-description"]']),
      images: [...new Set([...ldImages, ...pageImages])].filter((url) => /^https?:/.test(url))
    };
  }, { sku, sourceUrl });
}

function imageExtension(contentType, url) {
  const type = String(contentType || "").split(";")[0];
  if (type === "image/png") return ".png";
  if (type === "image/webp") return ".webp";
  if (type === "image/gif") return ".gif";
  const ext = path.extname(new URL(url).pathname).toLowerCase();
  return [".jpg", ".jpeg", ".png", ".webp", ".gif"].includes(ext) ? ext : ".jpg";
}

async function downloadImages(context, sku, urls) {
  const directory = path.join(productDir(sku), "images");
  await fsp.mkdir(directory, { recursive: true });
  const candidates = uniqueImageUrls(urls);
  const result = imageDownloadResult(candidates.length);
  const hashes = new Set();

  for (const url of candidates) {
    if (result.images.length >= 6) break;
    result.stats.attempted += 1;
    try {
      const response = await context.request.get(url, { timeout: 30000 });
      if (!response.ok()) {
        result.stats.failed += 1;
        continue;
      }
      const buffer = await response.body();
      const extension = detectImageExtension(buffer);
      if (!extension) {
        result.stats.failed += 1;
        continue;
      }
      const hash = crypto.createHash("sha256").update(buffer).digest("hex");
      if (hashes.has(hash)) {
        result.stats.duplicates += 1;
        continue;
      }
      hashes.add(hash);
      const filename = `${String(result.images.length + 1).padStart(2, "0")}${extension}`;
      await fsp.writeFile(path.join(directory, filename), buffer);
      result.images.push(`/data/products/${sku}/images/${filename}`);
    } catch {
      result.stats.failed += 1;
    }
  }
  result.stats.success = result.images.length;
  return result;
}

async function downloadPublicImages(sku, urls) {
  const directory = path.join(productDir(sku), "images");
  await fsp.mkdir(directory, { recursive: true });
  const candidates = uniqueImageUrls(urls);
  const result = imageDownloadResult(candidates.length);
  const hashes = new Set();

  for (const url of candidates) {
    if (result.images.length >= 6) break;
    result.stats.attempted += 1;
    try {
      const remote = new URL(url);
      const hostname = remote.hostname.toLowerCase();
      if (
        !["https:", "http:"].includes(remote.protocol) ||
        !(hostname === "walmart.com" || hostname.endsWith(".walmart.com") ||
          hostname === "walmartimages.com" || hostname.endsWith(".walmartimages.com"))
      ) {
        result.stats.failed += 1;
        continue;
      }
      const response = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/124 Safari/537.36",
          "Referer": "https://www.walmart.com/"
        },
        signal: AbortSignal.timeout(30000)
      });
      if (!response.ok) {
        result.stats.failed += 1;
        continue;
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      const extension = detectImageExtension(buffer);
      if (!extension) {
        result.stats.failed += 1;
        continue;
      }
      const hash = crypto.createHash("sha256").update(buffer).digest("hex");
      if (hashes.has(hash)) {
        result.stats.duplicates += 1;
        continue;
      }
      hashes.add(hash);
      const filename = `${String(result.images.length + 1).padStart(2, "0")}${extension}`;
      await fsp.writeFile(path.join(directory, filename), buffer);
      result.images.push(`/data/products/${sku}/images/${filename}`);
    } catch {
      result.stats.failed += 1;
    }
  }
  result.stats.success = result.images.length;
  return result;
}

async function importPageProduct(input) {
  const sku = safeSku(input.sku);
  const existing = await readJson(productFile(sku));
  if (existing) {
    return {
      ...existing,
      duplicateSkipped: true,
      duplicateMessage: "SKU 已存在，已跳过保存"
    };
  }
  const remoteImages = Array.isArray(input.images)
    ? uniqueImageUrls(input.images.filter((url) => /^https?:\/\//.test(String(url))))
    : [];
  const download = await downloadPublicImages(sku, remoteImages);
  return writeProduct({
    ...input,
    sku,
    image: firstValue(download.images[0], ""),
    images: download.images,
    imageStats: download.stats
  }, { skipIfExists: true });
}

async function isVerificationPage(page) {
  try {
    const bodyText = await page.locator("body").innerText({ timeout: 5000 });
    return /robot or human|verify your identity|captcha|press and hold/i.test(bodyText);
  } catch {
    return false;
  }
}

async function hasProductContent(page) {
  try {
    return await page.evaluate(() => {
      if (document.querySelector("h1")) return true;
      return [...document.querySelectorAll('script[type="application/ld+json"]')].some((script) =>
        /"@type"\s*:\s*"Product"/i.test(script.textContent || "")
      );
    });
  } catch {
    return false;
  }
}

async function waitForManualVerification(page) {
  if (!await isVerificationPage(page)) return;

  await page.bringToFront();
  const deadline = Date.now() + 5 * 60 * 1000;
  while (Date.now() < deadline) {
    if (page.isClosed()) {
      throw new Error("验证窗口已关闭，采集已取消");
    }
    if (!await isVerificationPage(page) && await hasProductContent(page)) {
      await page.waitForTimeout(2500);
      return;
    }
    await page.waitForTimeout(1000);
  }
  throw new Error("等待人工验证超时，请重新采集");
}

async function collectProduct(rawSku) {
  const sku = safeSku(rawSku);
  const browserEngine = getChromium();
  if (!fs.existsSync(CHROME_PATH)) {
    throw new Error("没有找到 Google Chrome，请确认 Chrome 已安装");
  }

  await fsp.mkdir(PROFILE_DIR, { recursive: true });
  const context = await browserEngine.launchPersistentContext(PROFILE_DIR, {
    executablePath: CHROME_PATH,
    headless: false,
    viewport: { width: 1400, height: 900 },
    locale: "en-US",
    args: ["--start-maximized"]
  });

  try {
    const page = context.pages()[0] || await context.newPage();
    const sourceUrl = `https://www.walmart.com/ip/${encodeURIComponent(sku)}`;
    await page.goto(sourceUrl, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForTimeout(4000);
    await waitForManualVerification(page);

    const data = await extractPageData(page, sku, sourceUrl);
    if (!data.title) {
      throw new Error("页面已打开，但没有识别到商品标题，请确认 SKU 正确");
    }
    const existing = await readJson(productFile(sku));
    if (existing) {
      return {
        ...existing,
        duplicateSkipped: true,
        duplicateMessage: "SKU 已存在，已跳过保存"
      };
    }
    const download = await downloadImages(context, sku, data.images);
    return writeProduct({
      ...data,
      image: firstValue(download.images[0], ""),
      images: download.images,
      imageStats: download.stats
    }, { skipIfExists: true });
  } finally {
    await context.close();
  }
}

function securityHeaders(response) {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  response.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self'"
  );
}

function publicOrigin(request) {
  const forwardedProtocol = String(request.headers["x-forwarded-proto"] || "")
    .split(",")[0].trim().toLowerCase();
  const protocol = TRUST_PROXY && ["http", "https"].includes(forwardedProtocol)
    ? forwardedProtocol
    : "http";
  const host = String(request.headers.host || `127.0.0.1:${PORT}`).trim();
  if (!/^[A-Za-z0-9.-]+(?::\d{1,5})?$/.test(host)) {
    throw new Error("请求域名无效");
  }
  return `${protocol}://${host}`;
}

function requestHost(request) {
  return String(request.headers.host || "")
    .split(":")[0]
    .trim()
    .toLowerCase();
}

function isAdminHost(request) {
  return requestHost(request) === "admin.zyamz.com";
}

function isDispatcherHost(request) {
  return requestHost(request) === "fandan.zyamz.com";
}

function isGiftHost(request) {
  return requestHost(request) === "go.zyamz.com";
}

function isGiftHostAllowedAsset(requestUrl) {
  const pathname = requestUrl.split("?")[0];
  return pathname === "/gift.css" ||
    pathname === "/gift.js" ||
    pathname === "/assets/site-icon.png" ||
    pathname.startsWith("/data/products/");
}

function isSharedStaticAsset(requestUrl) {
  return requestUrl.split("?")[0] === "/assets/site-icon.png";
}

function sendJson(response, status, payload) {
  const body = Buffer.from(JSON.stringify(payload));
  securityHeaders(response);
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store"
  });
  response.end(body);
}

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_JSON_BODY_BYTES) {
      const error = new Error("请求内容过大");
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    const error = new Error("请求数据格式错误");
    error.status = 400;
    throw error;
  }
}

async function serveFile(requestPath, response) {
  const requested = requestPath === "/" ? "/index.html" : requestPath;
  const decoded = decodeURIComponent(requested.split("?")[0]);
  if (decoded.startsWith("/data/") &&
      !/^\/data\/products\/[^/]+\/images\/[^/]+$/.test(decoded) &&
      !/^\/data\/b-orders\/[^/]+\/main\.[A-Za-z0-9]+$/.test(decoded) &&
      !/^\/data\/recharge-proofs\/F[0-9]+\.(png|jpg|jpeg|webp|gif)$/i.test(decoded)) {
    sendJson(response, 403, { error: "禁止访问" });
    return;
  }
  const file = path.resolve(ROOT, `.${decoded}`);
  if (!file.startsWith(`${ROOT}${path.sep}`)) {
    sendJson(response, 403, { error: "禁止访问" });
    return;
  }
  try {
    const stat = await fsp.stat(file);
    if (!stat.isFile()) throw new Error();
    securityHeaders(response);
    response.writeHead(200, {
      "Content-Type": MIME_TYPES[path.extname(file).toLowerCase()] || "application/octet-stream",
      "Content-Length": stat.size,
      "Cache-Control": [".html", ".js", ".css"].includes(path.extname(file).toLowerCase())
        ? "no-store"
        : "public, max-age=3600"
    });
    fs.createReadStream(file).pipe(response);
  } catch {
    sendJson(response, 404, { error: "文件不存在" });
  }
}

const server = http.createServer(async (request, response) => {
  try {
    enforceRateLimit(request, "general", 300, 60 * 1000);
    if (request.method === "OPTIONS") {
      const origin = String(request.headers.origin || "");
      const collectorRoute = ["/api/import-page", "/api/batch/next", "/api/batch/result"]
        .includes(request.url);
      if (!collectorRoute || !origin.startsWith("chrome-extension://")) {
        response.writeHead(403);
        response.end();
        return;
      }
      securityHeaders(response);
      response.writeHead(204, {
        "Access-Control-Allow-Origin": origin,
        "Vary": "Origin",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, X-Collector-Key"
      });
      response.end();
      return;
    }
    if (request.method === "GET" && isSharedStaticAsset(request.url)) {
      await serveFile(request.url, response);
      return;
    }
    if (request.method === "GET" && request.url === "/api/health") {
      sendJson(response, 200, {
        ok: true,
        service: "woxuanku",
        time: new Date().toISOString()
      });
      return;
    }
    if (request.method === "POST" && request.url === "/api/auth/admin/login") {
      enforceRateLimit(request, "staff-login", 10, 15 * 60 * 1000);
      const result = await adminLogin(await readBody(request));
      await appendAuditLog({
        request,
        user: result.user,
        action: "auth.staff_login",
        targetType: "staff",
        targetId: result.user.id,
        summary: `${result.user.employeeName || result.user.username} 登录后台`
      });
      sendJson(response, 200, result);
      return;
    }
    if (request.method === "GET" && request.url === "/api/auth/admin/me") {
      const user = await authenticateRequest(request, "staff");
      sendJson(response, 200, {
        user: {
          id: user.id,
          username: user.username,
          employeeName: user.employeeName,
          role: user.accessRole,
          isAdmin: ["admin", "superadmin"].includes(user.accessRole),
          isSuperAdmin: user.accessRole === "superadmin",
          isService: user.accessRole === "service",
          isDispatcher: user.accessRole === "dispatcher",
          isFinance: user.accessRole === "finance"
        }
      });
      return;
    }
    if (request.method === "POST" && request.url === "/api/auth/admin/regenerate") {
      const user = await authenticateRequest(request, "staff");
      if (user.accessRole !== "superadmin") throw new Error("只有最高管理员可以重新生成 admin 密码");
      sendJson(response, 200, { credentials: await regenerateAdmin() });
      return;
    }
    if (request.method === "GET" && request.url === "/api/collector-settings") {
      const user = await authenticateRequest(request, "staff");
      requireAdmin(user);
      sendJson(response, 200, await collectorSettings(false));
      return;
    }
    if (request.method === "POST" && request.url === "/api/collector-settings/regenerate") {
      const user = await authenticateRequest(request, "staff");
      requireAdmin(user);
      sendJson(response, 200, await collectorSettings(true));
      return;
    }
    if (request.method === "POST" && request.url === "/api/backups") {
      const user = await authenticateRequest(request, "staff");
      requireAdmin(user);
      await createBackup();
      sendJson(response, 200, { ok: true });
      return;
    }
    if (request.method === "POST" && request.url === "/api/auth/admin/password") {
      const user = await authenticateRequest(request, "staff");
      sendJson(response, 200, {
        user: await updateStaffProfile(user.id, await readBody(request))
      });
      return;
    }
    if (request.method === "POST" && request.url === "/api/auth/admin/profile") {
      const user = await authenticateRequest(request, "staff");
      sendJson(response, 200, {
        user: await updateStaffProfile(user.id, await readBody(request))
      });
      return;
    }
    if (request.method === "GET" && request.url === "/api/users") {
      const user = await authenticateRequest(request, "staff");
      requireAdmin(user);
      sendJson(response, 200, { users: await listStaffUsers() });
      return;
    }
    if (request.method === "GET" && request.url === "/api/audit-logs") {
      const user = await authenticateRequest(request, "staff");
      sendJson(response, 200, { logs: await listAuditLogs(user) });
      return;
    }
    if (request.method === "POST" && request.url === "/api/users") {
      const user = await authenticateRequest(request, "staff");
      requireAdmin(user);
      const created = await addStaffUser(await readBody(request));
      await appendAuditLog({
        request,
        user,
        action: "staff.create",
        targetType: "staff",
        targetId: created.id,
        summary: `新增后台用户：${created.employeeName || created.username}`,
        detail: { username: created.username, role: created.role }
      });
      sendJson(response, 200, { user: created });
      return;
    }
    if (request.method === "POST" && request.url.startsWith("/api/users/")) {
      const user = await authenticateRequest(request, "staff");
      requireAdmin(user);
      const id = decodeURIComponent(request.url.split("/").pop());
      const updated = await updateStaffUser(id, await readBody(request), user);
      await appendAuditLog({
        request,
        user,
        action: "staff.update",
        targetType: "staff",
        targetId: updated.id,
        summary: `修改后台用户：${updated.employeeName || updated.username}`,
        detail: { username: updated.username, role: updated.role, disabled: Boolean(updated.disabled) }
      });
      sendJson(response, 200, { user: updated });
      return;
    }
    if (request.method === "DELETE" && request.url.startsWith("/api/users/")) {
      const user = await authenticateRequest(request, "staff");
      requireAdmin(user);
      const id = decodeURIComponent(request.url.split("/").pop());
      const deleted = await deleteStaffUser(id);
      await appendAuditLog({
        request,
        user,
        action: "staff.delete",
        targetType: "staff",
        targetId: deleted.id,
        summary: `删除后台用户：${deleted.employeeName || deleted.username}`,
        detail: { username: deleted.username, role: deleted.role }
      });
      sendJson(response, 200, { user: deleted });
      return;
    }
    if (request.method === "GET" && request.url === "/api/customers") {
      const user = await authenticateRequest(request, "staff");
      requireAdmin(user);
      sendJson(response, 200, { customers: await listCustomers() });
      return;
    }
    if (request.method === "GET" && request.url === "/api/finance") {
      const user = await authenticateRequest(request, "staff");
      requireFinanceAccess(user);
      sendJson(response, 200, await financeSummary());
      return;
    }
    if (request.method === "GET" && request.url === "/api/dashboard-finance") {
      const user = await authenticateRequest(request, "staff");
      sendJson(response, 200, await dashboardFinanceSummary(user));
      return;
    }
    if (request.method === "POST" && request.url === "/api/finance/recharge") {
      const user = await authenticateRequest(request, "staff");
      requireRechargeAccess(user);
      const result = await rechargeCustomerPoints(await readBody(request), user);
      await appendAuditLog({
        request,
        user,
        action: "finance.recharge",
        targetType: "finance",
        targetId: result.transaction.id,
        summary: `给客户 ${result.customer.companyName} 充值 ${Number(result.transaction.amount || 0).toFixed(2)} 积分`,
        detail: {
          customerId: result.customer.id,
          companyName: result.customer.companyName,
          transactionId: result.transaction.id,
          proofImage: result.transaction.proofImage || ""
        }
      });
      sendJson(response, 200, result);
      return;
    }
    if (request.method === "POST" && request.url.startsWith("/api/customers/") &&
        request.url.endsWith("/assignee")) {
      const user = await authenticateRequest(request, "staff");
      requireAdmin(user);
      const id = decodeURIComponent(request.url.split("/")[3]);
      const result = await assignCustomerService(id, await readBody(request));
      await appendAuditLog({
        request,
        user,
        action: "customer.assign_service",
        targetType: "customer",
        targetId: id,
        summary: "分配客户归属客服",
        detail: { customerId: id }
      });
      sendJson(response, 200, result);
      return;
    }
    if (request.method === "POST" && request.url.startsWith("/api/customers/") &&
        request.url.endsWith("/password")) {
      const user = await authenticateRequest(request, "staff");
      requireAdmin(user);
      const id = decodeURIComponent(request.url.split("/")[3]);
      sendJson(response, 200, await updateCustomerPassword(id, await readBody(request)));
      return;
    }
    if (request.method === "DELETE" && request.url.startsWith("/api/customers/")) {
      const user = await authenticateRequest(request, "staff");
      requireAdmin(user);
      const id = decodeURIComponent(request.url.split("/").pop());
      sendJson(response, 200, { customer: await deleteCustomer(id) });
      return;
    }
    if (request.method === "GET" && request.url === "/api/invitations") {
      const user = await authenticateRequest(request, "staff");
      if (!["service", "admin", "superadmin"].includes(user.accessRole)) requireAdmin(user);
      const store = await readAuthStore();
      const invitations = store.invitations.map((invitation) => {
        const customer = store.customers.find((item) => item.id === invitation.usedBy);
        return {
          ...invitation,
          usedByUsername: customer?.username || "",
          usedByCompanyName: customer?.companyName || ""
        };
      });
      sendJson(response, 200, {
        invitations: user.accessRole === "service"
          ? invitations.filter((item) => item.createdByStaffId === user.id)
          : invitations
      });
      return;
    }
    if (request.method === "POST" && request.url === "/api/invitations") {
      const user = await authenticateRequest(request, "staff");
      if (!["service", "admin", "superadmin"].includes(user.accessRole)) requireAdmin(user);
      const invitation = await createInvitation(user);
      await appendAuditLog({
        request,
        user,
        action: "invitation.create",
        targetType: "invitation",
        targetId: invitation.code,
        summary: `生成邀请码：${invitation.code}`,
        detail: { code: invitation.code }
      });
      sendJson(response, 200, { invitation });
      return;
    }
    if (request.method === "POST" && request.url === "/api/auth/customer/register") {
      enforceRateLimit(request, "customer-register", 10, 60 * 60 * 1000);
      const result = await registerCustomer(await readBody(request));
      await appendAuditLog({
        request,
        user: result.user,
        action: "customer.register",
        targetType: "customer",
        targetId: result.user.id,
        summary: `客户注册：${result.user.companyName || result.user.username}`,
        detail: { username: result.user.username, companyName: result.user.companyName }
      });
      sendJson(response, 200, result);
      return;
    }
    if (request.method === "POST" && request.url === "/api/auth/customer/login") {
      enforceRateLimit(request, "customer-login", 15, 15 * 60 * 1000);
      sendJson(response, 200, await customerLogin(await readBody(request)));
      return;
    }
    if (request.method === "GET" && request.url === "/api/auth/customer/me") {
      const user = await authenticateRequest(request, "customer");
      const finance = await customerFinanceSummary(user.id);
      sendJson(response, 200, {
        user: {
          id: user.id,
          username: user.username,
          companyName: user.companyName,
          phone: user.phone,
          balance: finance.balance
        }
      });
      return;
    }
    if (request.method === "GET" && request.url === "/api/customer/finance") {
      const user = await authenticateRequest(request, "customer");
      sendJson(response, 200, await customerFinanceSummary(user.id));
      return;
    }
    if (request.method === "POST" && request.url === "/api/auth/customer/profile") {
      const user = await authenticateRequest(request, "customer");
      sendJson(response, 200, {
        user: await updateCustomerProfile(user.id, await readBody(request))
      });
      return;
    }
    if (request.method === "GET" && request.url === "/api/products") {
      const user = await authenticateAny(request, ["staff", "customer"]);
      requireNonServiceProductAccess(user);
      const list = await allProducts();
      sendJson(response, 200, {
        products: user.role === "customer"
          ? list.filter((product) => String(product.stockStatus || "有货") !== "缺货")
          : list
      });
      return;
    }
    if (request.method === "POST" && request.url === "/api/shares") {
      const user = await authenticateRequest(request, "staff");
      const body = await readBody(request);
      if (user.accessRole === "service") {
        const visibleBOrders = await filterBOrdersForStaff(user);
        const bOrderId = String(body.bOrderId || "").trim();
        if (!bOrderId || !visibleBOrders.some((order) => order.id === bOrderId)) {
          const error = new Error("无权生成该 B 品订单的赠品链接");
          error.status = 403;
          throw error;
        }
      }
      sendJson(response, 200, {
        share: await createShare(body, publicOrigin(request))
      });
      return;
    }
    if (request.method === "GET" && request.url.startsWith("/api/shares/")) {
      const share = await readShare(decodeURIComponent(request.url.split("/").pop()));
      if (!share) {
        sendJson(response, 404, { error: "This gift link does not exist." });
        return;
      }
      if (isShareExpired(share)) {
        sendJson(response, 410, { error: "This gift link has expired after 24 hours." });
        return;
      }
      sendJson(response, 200, {
        share: {
          ...share,
          expiresAt: new Date(shareExpiresAt(share)).toISOString()
        }
      });
      return;
    }
    if (request.method === "POST" && request.url === "/api/orders") {
      enforceRateLimit(request, "gift-claim", 20, 60 * 60 * 1000);
      sendJson(response, 200, { order: await createGiftOrder(await readBody(request)) });
      return;
    }
    if (request.method === "GET" && request.url === "/api/orders") {
      const user = await authenticateRequest(request, "staff");
      sendJson(response, 200, { orders: await filterGiftOrdersForStaff(user) });
      return;
    }
    if (request.method === "GET" && request.url === "/api/customer/orders") {
      const customer = await authenticateRequest(request, "customer");
      sendJson(response, 200, { orders: await customerOrderRows(customer.id) });
      return;
    }
    if (request.method === "POST" && request.url.startsWith("/api/customer/orders/")) {
      const customer = await authenticateRequest(request, "customer");
      const id = decodeURIComponent(request.url.split("/").pop());
      sendJson(response, 200, {
        order: await updateCustomerGiftOrder(id, customer.id, await readBody(request))
      });
      return;
    }
    if (request.method === "POST" && request.url === "/api/orders/batch") {
      const user = await authenticateRequest(request, "staff");
      requireOrderAccess(user);
      const body = await readBody(request);
      if (["service", "dispatcher"].includes(user.accessRole)) {
        const visible = await filterGiftOrdersForStaff(user);
        const visibleIds = new Set(visible.map((order) => order.recordId || order.id));
        body.ids = (body.ids || []).filter((id) => visibleIds.has(id));
      }
      const result = await batchUpdateGiftOrders(body, user);
      await appendAuditLog({
        request,
        user,
        action: "gift_order.batch_complete",
        targetType: "gift_order",
        targetId: "",
        summary: `批量标记赠品订单：${result.updatedCount || 0} 条`,
        detail: { updatedCount: result.updatedCount || 0, chargedCount: result.chargedCount || 0 }
      });
      sendJson(response, 200, result);
      return;
    }
    if (request.method === "POST" && request.url.startsWith("/api/orders/")) {
      const user = await authenticateRequest(request, "staff");
      const id = decodeURIComponent(request.url.split("/").pop());
      const body = await readBody(request);
      if (!staffCanEditGiftOrder(body)) requireAdmin(user);
  if (["service", "dispatcher"].includes(user.accessRole)) await requireVisibleGiftOrder(user, id);
      const order = await updateGiftOrder(id, body, user);
      await appendAuditLog({
        request,
        user,
        action: "gift_order.update",
        targetType: "gift_order",
        targetId: id,
        summary: `修改赠品订单：${order.id || id}`,
        detail: { orderId: order.id || "", status: order.status || "", pointsCharged: Boolean(order.pointsCharged) }
      });
      sendJson(response, 200, { order });
      return;
    }
    if (request.method === "DELETE" && request.url.startsWith("/api/orders/")) {
      const user = await authenticateRequest(request, "staff");
      requireAdmin(user);
      const id = decodeURIComponent(request.url.split("/").pop());
      const order = await deleteGiftOrder(id);
      await appendAuditLog({
        request,
        user,
        action: "gift_order.delete",
        targetType: "gift_order",
        targetId: id,
        summary: `删除赠品订单：${order.id || id}`,
        detail: { orderId: order.id || "" }
      });
      sendJson(response, 200, { order });
      return;
    }
    if (request.method === "POST" && request.url === "/api/b-orders") {
      const customer = await authenticateRequest(request, "customer");
      const body = await readBody(request);
      const order = Array.isArray(body.productIds)
        ? await createBOrders(body, customer)
        : await createBOrder(body, customer);
      sendJson(response, 200, { order });
      return;
    }
    if (request.method === "GET" && request.url === "/api/b-orders") {
      const user = await authenticateRequest(request, "staff");
      sendJson(response, 200, { orders: await filterBOrdersForStaff(user) });
      return;
    }
    if (request.method === "GET" && /^\/api\/b-orders\/[^/]+\/gift-image-products$/.test(request.url)) {
      const user = await authenticateRequest(request, "staff");
      const id = decodeURIComponent(request.url.split("/")[3]);
      sendJson(response, 200, await bOrderGiftImageProducts(id, user));
      return;
    }
    if (request.method === "POST" && /^\/api\/b-orders\/[^/]+\/gift-orders$/.test(request.url)) {
      const user = await authenticateRequest(request, "staff");
      requireBOrderGiftCodeAccess(user);
      const id = decodeURIComponent(request.url.split("/")[3]);
      const order = await createGiftOrderFromBOrderMsku(id, await readBody(request), user);
      await appendAuditLog({
        request,
        user,
        action: "b_order.gift_order.create",
        targetType: "gift_order",
        targetId: order.recordId || "",
        summary: `按 MSKU 创建赠品订单：${id}`,
        detail: {
          bOrderId: id,
          giftOrderRecordId: order.recordId || "",
          msku: order.msku || "",
          dispatcherStaffId: user.id || "",
          dispatcherStaffName: user.employeeName || user.username || ""
        }
      });
      sendJson(response, 200, { order });
      return;
    }
    if (request.method === "POST" && /^\/api\/b-orders\/[^/]+\/gift-codes$/.test(request.url)) {
      const user = await authenticateRequest(request, "staff");
      requireBOrderGiftCodeAccess(user);
      const id = decodeURIComponent(request.url.split("/")[3]);
      const result = await addBOrderGiftCode(id, user);
      await appendAuditLog({
        request,
        user,
        action: "b_order.gift_code.create",
        targetType: "b_order",
        targetId: id,
        summary: `新增 B品订单邀请码：${id}`,
        detail: {
          orderId: id,
          code: result.code,
          createdByStaffId: user.id || "",
          createdByStaffName: user.employeeName || user.username || "",
          createdByStaffRole: user.accessRole || ""
        }
      });
      sendJson(response, 200, result);
      return;
    }
    if (request.method === "DELETE" && /^\/api\/b-orders\/[^/]+\/gift-codes\/[^/]+$/.test(request.url)) {
      const user = await authenticateRequest(request, "staff");
      requireBOrderGiftCodeAccess(user);
      const parts = request.url.split("/");
      const id = decodeURIComponent(parts[3]);
      const code = decodeURIComponent(parts[5]);
      const result = await deleteBOrderGiftCode(id, code);
      await appendAuditLog({
        request,
        user,
        action: "b_order.gift_code.delete",
        targetType: "b_order",
        targetId: id,
        summary: `删除 B品订单邀请码：${id}`,
        detail: {
          orderId: id,
          code: result.code,
          deletedGiftOrderIds: result.deletedGiftOrders.map((order) => order.recordId || order.id)
        }
      });
      sendJson(response, 200, result);
      return;
    }
    if (request.method === "POST" && /^\/api\/b-orders\/[^/]+\/reviews\/\d+$/.test(request.url)) {
      const user = await authenticateRequest(request, "staff");
      requireDispatcher(user);
      const parts = request.url.split("/");
      const id = decodeURIComponent(parts[3]);
      const reviewIndex = Number(parts[5]);
      const body = await readBody(request);
      const order = await updateBOrderReviewUsed(id, reviewIndex, body.used, user);
      await appendAuditLog({
        request,
        user,
        action: "b_order.review.used",
        targetType: "b_order",
        targetId: id,
        summary: `${body.used ? "标记" : "取消"}B品订单评论已使用：${id}`,
        detail: {
          orderId: id,
          reviewIndex,
          used: Boolean(body.used)
        }
      });
      sendJson(response, 200, { order });
      return;
    }
    if (request.method === "POST" && request.url.startsWith("/api/b-orders/")) {
      const user = await authenticateRequest(request, "staff");
      requireAdmin(user);
      const id = decodeURIComponent(request.url.split("/").pop());
      const order = await updateBOrder(id, await readBody(request));
      await appendAuditLog({
        request,
        user,
        action: "b_order.update",
        targetType: "b_order",
        targetId: id,
        summary: `修改 B品订单：${order.id || id}`,
        detail: { orderId: order.id || "", asin: order.asin || "" }
      });
      sendJson(response, 200, { order });
      return;
    }
    if (request.method === "DELETE" && request.url.startsWith("/api/b-orders/")) {
      const user = await authenticateRequest(request, "staff");
      requireAdmin(user);
      const id = decodeURIComponent(request.url.split("/").pop());
      const order = await deleteBOrder(id);
      await appendAuditLog({
        request,
        user,
        action: "b_order.delete",
        targetType: "b_order",
        targetId: id,
        summary: `删除 B品订单：${order.id || id}`,
        detail: { orderId: order.id || "", asin: order.asin || "" }
      });
      sendJson(response, 200, { order });
      return;
    }
    if (request.method === "GET" && request.url === "/api/batch") {
      const user = await authenticateRequest(request, "staff");
      requireNonServiceProductAccess(user);
      sendJson(response, 200, { batch: await readBatchWithRecovery() });
      return;
    }
    if (request.method === "POST" && request.url === "/api/batch") {
      const user = await authenticateRequest(request, "staff");
      requireNonServiceProductAccess(user);
      sendJson(response, 200, { batch: await createBatch(await readBody(request)) });
      return;
    }
    if (request.method === "POST" && request.url === "/api/batch/next") {
      await authenticateCollector(request);
      const origin = String(request.headers.origin || "");
      if (origin.startsWith("chrome-extension://")) response.setHeader("Access-Control-Allow-Origin", origin);
      sendJson(response, 200, await nextBatchItem());
      return;
    }
    if (request.method === "POST" && request.url === "/api/batch/result") {
      await authenticateCollector(request);
      const origin = String(request.headers.origin || "");
      if (origin.startsWith("chrome-extension://")) response.setHeader("Access-Control-Allow-Origin", origin);
      sendJson(response, 200, { batch: await updateBatchItem(await readBody(request)) });
      return;
    }
    if (request.method === "POST" && request.url === "/api/batch/action") {
      const user = await authenticateRequest(request, "staff");
      requireNonServiceProductAccess(user);
      const body = await readBody(request);
      sendJson(response, 200, { batch: await batchAction(body.action) });
      return;
    }
    if (request.method === "POST" && request.url === "/api/collect") {
      const user = await authenticateRequest(request, "staff");
      requireNonServiceProductAccess(user);
      if (!LOCAL_BROWSER_COLLECT_ENABLED) {
        const error = new Error("云端已关闭内置浏览器采集，请使用本地 Chrome 采集器");
        error.status = 503;
        throw error;
      }
      const body = await readBody(request);
      sendJson(response, 200, { product: await collectProduct(body.sku) });
      return;
    }
    if (request.method === "POST" && request.url === "/api/import-page") {
      await authenticateCollector(request);
      const origin = String(request.headers.origin || "");
      if (origin.startsWith("chrome-extension://")) response.setHeader("Access-Control-Allow-Origin", origin);
      sendJson(response, 200, { product: await importPageProduct(await readBody(request)) });
      return;
    }
    if (request.method === "POST" && request.url === "/api/products") {
      const user = await authenticateRequest(request, "staff");
      requireAdmin(user);
      sendJson(response, 200, { product: await writeProduct(await readBody(request)) });
      return;
    }
    if (request.method === "POST" && /^\/api\/products\/[^/]+\/stock$/.test(request.url)) {
      const user = await authenticateRequest(request, "staff");
      requireAdmin(user);
      const sku = decodeURIComponent(request.url.split("/")[3]);
      const body = await readBody(request);
      const product = await updateProductStockStatus(sku, body.stockStatus);
      await appendAuditLog({
        request,
        user,
        action: "product.stock.update",
        targetType: "product",
        targetId: product.sku,
        summary: `修改商品库存状态：${product.sku} ${product.stockStatus}`,
        detail: { sku: product.sku, msku: product.msku, stockStatus: product.stockStatus }
      });
      sendJson(response, 200, { product });
      return;
    }
    if (request.method === "DELETE" && request.url.startsWith("/api/products/")) {
      const user = await authenticateRequest(request, "staff");
      requireAdmin(user);
      const sku = safeSku(decodeURIComponent(request.url.split("/").pop()));
      await fsp.rm(productDir(sku), { recursive: true, force: true });
      sendJson(response, 200, { ok: true });
      return;
    }
    if (request.method === "GET" && request.url.startsWith("/gift/")) {
      await serveFile("/gift.html", response);
      return;
    }
    if (request.method === "GET" && isGiftHost(request) &&
        /^\/[A-Za-z0-9_-]{8,64}(?:\?.*)?$/.test(request.url)) {
      await serveFile("/gift.html", response);
      return;
    }
    if (request.method === "GET" && isGiftHost(request) && isGiftHostAllowedAsset(request.url)) {
      await serveFile(request.url, response);
      return;
    }
    if (request.method === "GET" && isGiftHost(request)) {
      sendJson(response, 404, { error: "Gift link not found." });
      return;
    }
    if (request.method === "GET" && ["/", "/index.html"].includes(request.url.split("?")[0])) {
      await serveFile(isAdminHost(request) || isDispatcherHost(request) ? "/index.html" : "/b-order.html", response);
      return;
    }
    if (request.method === "GET" && ["/dispatcher", "/dispatcher/"].includes(request.url.split("?")[0])) {
      await serveFile("/index.html", response);
      return;
    }
    if (request.method === "GET" && ["/admin", "/admin/"].includes(request.url.split("?")[0])) {
      await serveFile("/index.html", response);
      return;
    }
    if (request.method === "GET" && ["/b-order", "/b-order/"].includes(request.url.split("?")[0]) && isDispatcherHost(request)) {
      await serveFile("/index.html", response);
      return;
    }
    if (request.method === "GET" && ["/b-order", "/b-order/"].includes(request.url.split("?")[0])) {
      await serveFile("/b-order.html", response);
      return;
    }
    if (request.method === "GET") {
      await serveFile(request.url, response);
      return;
    }
    sendJson(response, 404, { error: "接口不存在" });
  } catch (error) {
    if (!error.status || error.status >= 500) console.error(error);
    sendJson(response, error.status || 400, { error: error.message || "本地脚本执行失败" });
  }
});

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`沃选库已启动：http://127.0.0.1:${PORT}`);
    console.log(`局域网访问：http://${localNetworkAddress()}:${PORT}`);
    console.log("采集商品时会自动打开 Google Chrome");
    readAuthStore()
      .then(() => createBackup())
      .catch((error) => console.error("启动初始化失败：", error.message));
    const backupTimer = setInterval(() => {
      createBackup().catch((error) => console.error("自动备份失败：", error.message));
    }, 24 * 60 * 60 * 1000);
    backupTimer.unref();
  });
}

module.exports = {
  allProducts,
  allGiftOrders,
  allBOrders,
  buildCustomerOrderRows,
  customerOrderRows,
  staffCanEditGiftOrder,
  giftOrderBatchSummary,
  giftOrderInformationComplete,
  batchUpdateGiftOrders,
  createBOrder,
  createBOrders,
  createGiftOrder,
  createShare,
  createInvitation,
  listCustomers,
  listStaffUsers,
  addStaffUser,
  updateStaffUser,
  deleteStaffUser,
  updateStaffProfile,
  requireAdmin,
  createBackup,
  updateCustomerPassword,
  deleteCustomer,
  updateCustomerProfile,
  registerCustomer,
  customerLogin,
  adminLogin,
  readShare,
  updateGiftOrder,
  deleteGiftOrder,
  updateBOrder,
  deleteBOrder,
  server
};
