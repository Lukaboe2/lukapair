const { 
    pantherId,
    removeFile,
    sendSessionMessage
} = require('../luka');
const { SESSION_PREFIX, PANTHER_SESSION_PREFIX, GC_JID, BOT_REPO, WA_CHANNEL, MSG_FOOTER } = require('../config');
const express = require('express');
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');
let router = express.Router();
const pino = require("pino");
const {
    default: pantherConnect,
    useMultiFileAuthState,
    delay,
    makeCacheableSignalKeyStore,
    jidNormalizedUser,
    Browsers
} = require("@whiskeysockets/baileys");

const sessionDir = path.join(__dirname, "session");
// Keep the known-compatible WhatsApp Web version used by the working
// reference pairing flow. Fetching a newer upstream version can mismatch the
// installed Baileys protocol definitions and produce rejected codes.
const WA_WEB_VERSION = [2, 3000, 1056653580];

// Cleanup stale session dirs older than 10 minutes on startup
try {
    if (fs.existsSync(sessionDir)) {
        const cutoff = Date.now() - 10 * 60 * 1000;
        for (const entry of fs.readdirSync(sessionDir)) {
            try {
                const p = path.join(sessionDir, entry);
                if (fs.statSync(p).isDirectory() && fs.statSync(p).mtimeMs < cutoff) {
                    fs.rmSync(p, { recursive: true, force: true });
                }
            } catch (_) {}
        }
    }
} catch (_) {}

router.get('/', async (req, res) => {
    const id = pantherId();
    let num = String(req.query.number || '')
        .replace(/[\s\-().+]/g, '')
        .replace(/[^0-9]/g, '')
        .replace(/^00/, '');
    const bot = String(req.query.bot || 'ultra').toLowerCase() === 'panther' ? 'panther' : 'ultra';
    const sessionPrefix = bot === 'luka' ? PANTHER_SESSION_PREFIX : SESSION_PREFIX;
    let responseSent = false;
    let sessionCleanedUp = false;
    let pairingDone = false;
    let pairingRequested = false;
    let lastCredsSave = Promise.resolve();
    let sessionHandled = false;
    let reconnects = 0;
    const MAX_RECONNECTS = 5;

    if (!/^\d{6,15}$/.test(num) || num.startsWith('0')) {
        return res.status(400).json({
            code: 'Invalid WhatsApp number. Use the country code and digits only, for example 254712345678.'
        });
    }

    async function cleanUpSession() {
        if (!sessionCleanedUp) {
            sessionCleanedUp = true;
            try { await removeFile(path.join(sessionDir, id)); } catch (_) {}
        }
    }

    async function PANTHER_PAIR_CODE() {
        const { state, saveCreds } = await useMultiFileAuthState(path.join(sessionDir, id));

        let Panther;
        try {
            const pinoLogger = pino({ level: "fatal" }).child({ level: "fatal" });
            Panther = pantherConnect({
                version: WA_WEB_VERSION,
                auth: {
                    creds: state.creds,
                    keys: makeCacheableSignalKeyStore(state.keys, pinoLogger),
                },
                printQRInTerminal: false,
                logger: pinoLogger,
                browser: Browsers.ubuntu("Chrome"),
                syncFullHistory: false,
                generateHighQualityLinkPreview: true,
                shouldIgnoreJid: jid => !!jid?.endsWith('@g.us'),
                getMessage: async () => undefined,
                markOnlineOnConnect: true,
                connectTimeoutMs: 60000,
                keepAliveIntervalMs: 30000,
                defaultQueryTimeoutMs: 60000
            });
        } catch (err) {
            console.error(`[pair:${id}] pantherConnect failed:`, err.message);
            if (!responseSent && !res.headersSent) {
                res.status(500).json({ code: "Service is Currently Unavailable" });
                responseSent = true;
            }
            await cleanUpSession();
            return;
        }

        Panther.ev.on('creds.update', () => {
            lastCredsSave = saveCreds().catch((err) => {
                console.error(`[pair:${id}] Credential save failed:`, err.message);
            });
        });

        Panther.ev.on("connection.update", async (s) => {
            const { connection, lastDisconnect, qr } = s;
            const statusCode = lastDisconnect?.error?.output?.statusCode;

            // WhatsApp emits the first QR reference when the socket is ready
            // for a pairing-code request. Requesting earlier can produce a
            // code that the phone rejects as expired or invalid.
            if (qr && !pairingRequested && !Panther.authState.creds.registered) {
                pairingRequested = true;
                try {
                    const code = await Panther.requestPairingCode(num);
                    if (!code) throw new Error('WhatsApp returned an empty pairing code');
                    console.log(`[pair:${id}] Got code: ${code}`);
                    if (!responseSent && !res.headersSent) {
                        res.json({ code: code });
                        responseSent = true;
                    }
                } catch (codeErr) {
                    console.error(`[pair:${id}] requestPairingCode error:`, codeErr.message);
                    if (!responseSent && !res.headersSent) {
                        res.status(502).json({
                            code: "Failed to generate pairing code",
                            message: codeErr.message
                        });
                        responseSent = true;
                    }
                    await cleanUpSession();
                }
            }

            if (connection === "open") {
                pairingDone = true;
                if (sessionHandled) return;
                sessionHandled = true;
                try {
                    // Strip the ":device" suffix so the message goes to the
                    // user's own chat, falling back to the number they typed.
                    const rawId = Panther.user?.id;
                    const ownerJid = rawId ? jidNormalizedUser(rawId) : `${num}@s.whatsapp.net`;

                    // Give the fresh socket time to finish its post-login
                    // handshake; sending the instant it opens often fails.
                    await delay(4000);

                    await delay(1500);
                    await saveCreds();
                    await lastCredsSave;

                    let sessionData = null;
                    let attempts = 0;
                    while (attempts < 15 && !sessionData) {
                        try {
                            const credsPath = path.join(sessionDir, id, "creds.json");
                            if (fs.existsSync(credsPath)) {
                                const data = fs.readFileSync(credsPath);
                                if (data && data.length > 100) { sessionData = data; break; }
                            }
                            await delay(8000);
                        } catch (_) { await delay(2000); }
                        attempts++;
                    }

                    if (!sessionData) { await cleanUpSession(); return; }

                    // Match the reference pairing implementation: the
                    // session is the complete creds.json encoded as base64
                    // with the GuruTech prefix. Keep the prefix in config so
                    // every generated ID starts with GURU~.
                    // Gzip-compressed session, text-encoded so it can be sent as a message.
                    const sessionId = sessionPrefix + zlib.gzipSync(sessionData, { level: 9 }).toString('base64');

                    let sessionSent = false, sendAttempts = 0;
                    while (sendAttempts < 5 && !sessionSent) {
                        try {
                            await sendSessionMessage(Panther, ownerJid, { sessionId, repo: BOT_REPO, channel: WA_CHANNEL, footer: MSG_FOOTER });
                            sessionSent = true;
                            console.log(`[pair:${id}] Session sent successfully`);
                        } catch (sendError) {
                            console.error(`[pair:${id}] Send attempt ${sendAttempts + 1} failed:`, sendError.message);
                            sendAttempts++;
                            if (sendAttempts < 5) await delay(3000);
                        }
                    }

                    try { await Panther.groupAcceptInvite(GC_JID); } catch (groupError) {
                        console.error(`[pair:${id}] Group join skipped:`, groupError.message);
                    }

                    await delay(3000);
                    try { await Panther.ws.close(); } catch (_) {}
                } catch (sessionError) {
                    console.error(`[pair:${id}] Session processing error:`, sessionError.message);
                } finally {
                    await cleanUpSession();
                }

            } else if (connection === "close") {
                // Never silently replace a pairing socket after the code was
                // sent. A replacement socket creates a new code while the
                // browser still displays the old one, which WhatsApp rejects
                // as expired or invalid. Ask the user to request a fresh code.
                const registered = !!Panther.authState.creds.registered;
                const loggedOut = statusCode === 401;
                if (!sessionHandled && !loggedOut && (statusCode === 515 || registered) && reconnects < MAX_RECONNECTS) {
                    // 515 = WhatsApp accepted the pairing and wants a restart.
                    // Any other close after the phone linked is treated the
                    // same way, so the session dir is not deleted before the
                    // "connected" message and session ID are sent.
                    reconnects++;
                    await lastCredsSave;
                    console.log(`[pair:${id}] Closed (${statusCode || 'unknown'}) after pairing; reconnect ${reconnects}/${MAX_RECONNECTS}.`);
                    await delay(1000);
                    return PANTHER_PAIR_CODE();
                }
                if (sessionHandled) return; // open handler cleans up itself
                if (!pairingDone) {
                    console.warn(`[pair:${id}] Pairing socket closed (${statusCode || 'unknown'}); request a fresh code.`);
                }
                await cleanUpSession();
            }
        });

        if (Panther.authState.creds.registered) {
            console.log(`[pair:${id}] Creds already registered — awaiting reconnect/open`);
        }
    }

    try {
        await PANTHER_PAIR_CODE();
    } catch (finalError) {
        console.error(`[pair:${id}] Final error:`, finalError.message);
        await cleanUpSession();
        if (!responseSent && !res.headersSent) {
            res.status(500).json({ code: "Service Error" });
        }
    }
});

module.exports = router;
