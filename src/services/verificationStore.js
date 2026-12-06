import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const file = path.resolve("data/verifications.json");
const CODE_TTL_MS = 10 * 60 * 1000;

function load() {
    try {
        if (!fs.existsSync(file)) return {};
        const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch (error) {
        console.error("Could not read verification store:", error.message);
        throw new Error("Verification storage is unavailable.");
    }
}

function save(data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(temp, file);
}

function normalizeCode(code) {
    return String(code || "").trim().toUpperCase();
}

export function createVerification(discordId) {
    const data = load();
    const now = Date.now();

    for (const [key, value] of Object.entries(data)) {
        if (!key.startsWith("verified:") && (!value?.createdAt || now - value.createdAt > CODE_TTL_MS)) {
            delete data[key];
        }
    }

    let code;
    do {
        code = "SB-" + crypto.randomBytes(5).toString("hex").toUpperCase();
    } while (data[code]);

    data[code] = { discordId: String(discordId), createdAt: now };
    save(data);
    return code;
}

export function getVerification(code) {
    const cleanCode = normalizeCode(code);
    if (!/^SB-[A-F0-9]{10}$/.test(cleanCode)) return null;

    const data = load();
    const verification = data[cleanCode];
    if (!verification) return null;

    if (!verification.createdAt || Date.now() - verification.createdAt > CODE_TTL_MS) {
        delete data[cleanCode];
        save(data);
        return null;
    }

    return { code: cleanCode, discordId: verification.discordId };
}

export function consumeVerification(code) {
    const verification = getVerification(code);
    if (!verification) return null;

    const data = load();
    if (!data[verification.code]) return null;
    delete data[verification.code];
    save(data);
    return verification;
}

export function setVerified(discordId, username) {
    const data = load();
    data[`verified:${discordId}`] = {
        discordId: String(discordId),
        username: String(username),
        verifiedAt: Date.now()
    };
    save(data);
}

export function getVerified(discordId) {
    return load()[`verified:${discordId}`] || null;
}

export function removeVerified(discordId) {
    const data = load();
    delete data[`verified:${discordId}`];
    save(data);
}
