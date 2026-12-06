import express from "express";
import crypto from "node:crypto";
import {
    getVerification,
    consumeVerification,
    setVerified,
    getVerified
} from "./services/verificationStore.js";

function safeEqual(a, b) {
    const left = Buffer.from(a, "utf8");
    const right = Buffer.from(b, "utf8");
    return left.length === right.length && crypto.timingSafeEqual(left, right);
}

export function startApi(client) {
    const app = express();
    app.disable("x-powered-by");
    app.use(express.json({ limit: "10kb" }));

    function auth(req, res, next) {
        const supplied = req.get("x-shrekbook-secret") || "";
        const expected = process.env.SHREKBOOK_API_SECRET || "";
        if (!expected || !safeEqual(supplied, expected)) {
            return res.status(401).json({ error: "Unauthorized" });
        }
        next();
    }

    app.get("/health", (_req, res) => {
        res.json({ ok: true, service: "shrekbook-discord-bot" });
    });

    app.post("/api/verification/complete", auth, async (req, res) => {
        try {
            const code = typeof req.body?.code === "string" ? req.body.code : "";
            const username = typeof req.body?.shrekbookUsername === "string"
                ? req.body.shrekbookUsername.trim()
                : "";

            if (!username || username.length > 32) {
                return res.status(400).json({ error: "A valid ShrekBook username is required." });
            }

            const verification = getVerification(code);
            if (!verification) {
                return res.status(400).json({ error: "This verification code is invalid or expired. Run /verify for a new one." });
            }

            const guild = await client.guilds.fetch(process.env.DISCORD_GUILD_ID);
            const [member, role, botMember] = await Promise.all([
                guild.members.fetch(verification.discordId),
                guild.roles.fetch(process.env.SHREKBOOK_ROLE_ID),
                guild.members.fetchMe()
            ]);

            if (!role || role.managed) {
                return res.status(500).json({ error: "The ShrekBook User role is missing or managed." });
            }
            if (role.position >= botMember.roles.highest.position) {
                return res.status(500).json({ error: "Move the bot's role above ShrekBook User in Server Settings → Roles." });
            }

            // Only consume the code after Discord has accepted the role assignment.
            await member.roles.add(role, "ShrekBook account verified");
            const consumed = consumeVerification(verification.code);
            if (!consumed || consumed.discordId !== verification.discordId) {
                return res.status(409).json({ error: "This verification code was already used. Run /verify again." });
            }

            setVerified(verification.discordId, username);

            try {
                await member.send(`🟢 ShrekBook verification complete! Your Discord account is now linked to ${username}.`);
            } catch {
                // DMs may be disabled; verification itself is still successful.
            }

            return res.json({
                success: true,
                discordId: verification.discordId,
                shrekbookUsername: username
            });
        } catch (error) {
            console.error("Verification completion error:", error);
            return res.status(500).json({ error: "Verification failed. Please try again." });
        }
    });

    app.get("/api/verification/status/:discordId", auth, (req, res) => {
        const account = getVerified(req.params.discordId);
        res.json({ verified: Boolean(account), account });
    });

    const port = Number(process.env.PORT || 8787);
    const host = process.env.API_HOST || "0.0.0.0";
    app.listen(port, host, () => {
        console.log(`🌐 Bot API listening on ${host}:${port}`);
    });
}
