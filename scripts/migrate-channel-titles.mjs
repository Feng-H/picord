#!/usr/bin/env node
// 把存量「裸名」频道标题迁移到规范写法「#名字」(ADR-0010)。
// 用法:node scripts/migrate-channel-titles.mjs [--apply]
//   默认 dry-run:只打印会改哪些;加 --apply 才真正改名。
//   改名走产品自己的 updateSession 路径(幂等:normalizeChannelName 先去 # 再统一补),
//   不直接碰数据库。跑之前先备份 ~/.picord/pocket.sqlite(连同 -wal/-shm)。
import { execSync } from "node:child_process";

const base = "http://172.19.0.1:8790";
const apply = process.argv.includes("--apply");

const token = execSync(
    "journalctl --user -u picord.service -n 200 --no-pager | grep -o 'token=[A-Za-z0-9]*' | tail -1",
)
    .toString()
    .trim()
    .slice("token=".length);

let cookie = "";

async function call(path, { method = "GET", body } = {}) {
    const init = { method, headers: { "x-pocket": "1" }, redirect: "manual" };

    if (cookie !== "") {
        init.headers.cookie = cookie;
    }

    if (body !== undefined) {
        init.body = JSON.stringify(body);
        init.headers["content-type"] = "application/json";
    }

    const out = await fetch(`${base}${path}`, init);

    cookie = out.headers.get("set-cookie") ?? cookie;

    return out;
}

// 1. 登录(token 换 cookie)
const login = await call(`/login?token=${token}`);

if (login.status !== 303) {
    console.error(`登录失败 status=${login.status}`);
    process.exit(1);
}

// 2. 找出裸名频道
const sessions = await (await call("/api/sessions")).json();
const channels = sessions.filter((s) => s.channel === true);
const plan = channels.filter((s) => !String(s.title ?? "").startsWith("#"));

console.log(`频道 ${channels.length} 个,其中待迁移 ${plan.length} 个:`);

for (const s of plan) {
    const bare = String(s.title ?? "").replace(/^#/, "");

    console.log(`  ${s.id}: ${JSON.stringify(s.title)} → "#${bare}"`);
}

if (plan.length === 0) {
    console.log("无需迁移:所有频道标题都已是规范写法。");
    process.exit(0);
}

if (!apply) {
    console.log("dry-run 结束;确认无误后加 --apply 执行。");
    process.exit(0);
}

// 3. 逐个改名(产品自己的写法:normalizeChannelName 规范化后存 "#名字")
const failures = [];

for (const s of plan) {
    const bare = String(s.title ?? "").replace(/^#/, "");
    const out = await call(`/api/sessions/${s.id}`, { method: "POST", body: { title: bare } });

    if (out.status !== 200) {
        const detail = await out.text();

        console.error(`✗ ${s.id} 改名失败 status=${out.status}: ${detail}`);
        failures.push(s.id);
        continue;
    }

    console.log(`✓ ${s.id}: "${s.title}" → "#${bare}"`);
}

// 4. 复核
const after = await (await call("/api/sessions")).json();
const bad = after.filter((s) => s.channel === true && !String(s.title ?? "").startsWith("#"));

if (failures.length > 0) {
    console.error(`有 ${failures.length} 个迁移失败(见上),其余已完成;处理后可重跑本脚本。`);
    process.exit(1);
}

if (bad.length === 0) {
    console.log("迁移完成:所有频道标题都已是规范写法 #名字。");
} else {
    console.error(`仍有 ${bad.length} 个未迁移:${bad.map((s) => s.id).join(", ")}`);
    process.exit(1);
}
