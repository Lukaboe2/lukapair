const { 
    pantherId,
    removeFile,
    sendSessionMessage
} = require('../luka');
const { SESSION_PREFIX, PANTHER_SESSION_PREFIX, GC_JID, BOT_REPO, WA_CHANNEL, MSG_FOOTER } = require('../config');
const QRCode = require('qrcode');
const zlib = require('zlib');
const express = require('express');
const path = require('path');
const fs = require('fs');
let router = express.Router();
const pino = require("pino");
const {
    default: pantherConnect,
    useMultiFileAuthState,
    Browsers,
    delay
} = require("@whiskeysockets/baileys");

const sessionDir = path.join(__dirname, "session");
const WA_WEB_VERSION = [2, 3000, 1056653580];

router.get('/session', async (req, res) => {
    const id = pantherId();
    const bot = String(req.query.bot || 'ultra').toLowerCase() === 'panther' ? 'panther' : 'ultra';
    const sessionPrefix = bot === 'luka' ? PANTHER_SESSION_PREFIX : SESSION_PREFIX;
    let responseSent = false;
    let sessionCleanedUp = false;

    async function cleanUpSession() {
        if (!sessionCleanedUp) {
            await removeFile(path.join(sessionDir, id));
            sessionCleanedUp = true;
        }
    }

    async function PANTHER_QR_CODE() {
        const { state, saveCreds } = await useMultiFileAuthState(path.join(sessionDir, id));
        try {
            let Panther = pantherConnect({
                version: WA_WEB_VERSION,
                auth: state,
                printQRInTerminal: false,
                logger: pino({ level: "silent" }),
                browser: Browsers.ubuntu("Chrome"),
                connectTimeoutMs: 60000,
                keepAliveIntervalMs: 30000
            });

            Panther.ev.on('creds.update', saveCreds);
            Panther.ev.on("connection.update", async (s) => {
                const { connection, lastDisconnect, qr } = s;

                if (qr && !responseSent) {
                    const qrImage = await QRCode.toDataURL(qr);
                    if (!res.headersSent) {
                        res.send(`
                            <!DOCTYPE html>
                            <html>
                            <head>
                                <title>LUKA-XMD | QR CODE</title>
                                <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
                                <link rel="preconnect" href="https://fonts.googleapis.com">
                                <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&display=swap" rel="stylesheet">
                                <style>
                                    * , *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
                                    :root { color-scheme: dark; }
                                    body {
                                        min-height: 100vh; display: flex; align-items: center; justify-content: center;
                                        padding: 24px; overflow-x: hidden; position: relative;
                                        font-family: 'Inter', sans-serif; color: #f5f3ff;
                                        background: radial-gradient(ellipse at 15% 10%, rgba(147,51,234,.30), transparent 42%),
                                                    radial-gradient(ellipse at 90% 85%, rgba(124,58,237,.24), transparent 40%),
                                                    linear-gradient(145deg, #090612 0%, #130b25 48%, #080611 100%);
                                    }
                                    body::before, body::after {
                                        content: ''; position: fixed; width: 280px; height: 280px; border-radius: 50%;
                                        filter: blur(85px); opacity: .35; pointer-events: none; z-index: 0;
                                    }
                                    body::before { background: #9333ea; top: -110px; left: -90px; }
                                    body::after { background: #6d28d9; right: -100px; bottom: -120px; }
                                    .container {
                                        position: relative; z-index: 1; text-align: center; width: 100%; max-width: 430px;
                                        padding: 34px 26px 28px; border-radius: 30px;
                                        background: linear-gradient(145deg, rgba(255,255,255,.105), rgba(255,255,255,.035));
                                        border: 1px solid rgba(216,180,254,.22);
                                        box-shadow: 0 28px 80px rgba(0,0,0,.52), inset 0 1px 0 rgba(255,255,255,.12), 0 0 45px rgba(124,58,237,.12);
                                        backdrop-filter: blur(22px); -webkit-backdrop-filter: blur(22px);
                                    }
                                    .logo-ring {
                                        width: 66px; height: 66px; border-radius: 22px; display: flex; align-items: center; justify-content: center;
                                        margin: 0 auto 18px; color: white;
                                        background: linear-gradient(135deg, #a855f7, #6d28d9);
                                        border: 1px solid rgba(255,255,255,.25);
                                        box-shadow: 0 10px 32px rgba(124,58,237,.42), inset 0 1px 0 rgba(255,255,255,.3);
                                    }
                                    .logo-ring svg { width: 30px; height: 30px; fill: #fff; }
                                    h1 {
                                        font-size: 1.45rem; font-weight: 800; letter-spacing: .04em;
                                        background: linear-gradient(110deg, #f5d0fe, #c084fc 48%, #8b5cf6);
                                        -webkit-background-clip: text; -webkit-text-fill-color: transparent; background-clip: text;
                                        margin-bottom: 8px;
                                    }
                                    p.sub { color: #c4b5d9; font-size: .82rem; line-height: 1.6; margin-bottom: 22px; }
                                    .qr-wrap {
                                        position: relative; padding: 18px; margin: 0 auto 20px; width: fit-content; max-width: 100%;
                                        border-radius: 24px; background: rgba(255,255,255,.92);
                                        border: 1px solid rgba(216,180,254,.75);
                                        box-shadow: 0 0 0 7px rgba(168,85,247,.10), 0 18px 42px rgba(0,0,0,.32), 0 0 34px rgba(168,85,247,.20);
                                    }
                                    .qr-wrap img {
                                        display: block; width: 260px; height: 260px; max-width: 100%; object-fit: contain;
                                        border-radius: 8px; background: #fff; animation: qrGlow 2.8s ease-in-out infinite;
                                    }
                                    @keyframes qrGlow {
                                        0%,100% { box-shadow: 0 0 0 0 rgba(168,85,247,.12); }
                                        50% { box-shadow: 0 0 0 8px rgba(168,85,247,.10); }
                                    }
                                    .badge {
                                        display: inline-flex; align-items: center; gap: 8px; margin-bottom: 22px;
                                        padding: 7px 15px; border-radius: 999px; font-size: .72rem; font-weight: 700; letter-spacing: .04em;
                                        color: #e9d5ff; background: rgba(168,85,247,.13); border: 1px solid rgba(192,132,252,.28);
                                        box-shadow: inset 0 1px 0 rgba(255,255,255,.08);
                                    }
                                    .dot { width: 7px; height: 7px; border-radius: 50%; background: #4ade80; box-shadow: 0 0 9px #4ade80; }
                                    .back-btn {
                                        display: inline-flex; align-items: center; justify-content: center; gap: 8px;
                                        padding: 12px 25px; border-radius: 14px; text-decoration: none; cursor: pointer;
                                        color: #fff; font-size: .83rem; font-weight: 700;
                                        background: linear-gradient(115deg, #9333ea, #6d28d9 55%, #7c3aed);
                                        border: 1px solid rgba(216,180,254,.28);
                                        box-shadow: 0 10px 26px rgba(109,40,217,.32), inset 0 1px 0 rgba(255,255,255,.22);
                                        transition: transform .2s ease, box-shadow .2s ease, filter .2s ease;
                                    }
                                    .back-btn:hover { transform: translateY(-2px); filter: brightness(1.12); box-shadow: 0 14px 32px rgba(124,58,237,.42); }
                                    @media (max-width: 480px) {
                                        body { padding: 16px; }
                                        .container { padding: 28px 18px 24px; border-radius: 25px; }
                                        .qr-wrap { padding: 13px; border-radius: 20px; }
                                        .qr-wrap img { width: 220px; height: 220px; }
                                    }
                                    @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }
                                </style>
                            </head>
                            <body>
                                <div class="container">
                                    <div class="logo-ring">
                                        <svg viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 14.5v-9l6 4.5-6 4.5z"/></svg>
                                    </div>
                                    <h1>LUKA QR CODE</h1>
                                    <p class="sub">Scan QR in WhatsApp → Linked Devices → Link a Device</p>
                                    <span class="badge"><span class="dot"></span> Ready to Scan</span>
                                    <div class="qr-wrap">
                                        <img src="${qrImage}" alt="QR Code"/>
                                    </div>
                                    <a href="./" class="back-btn">← Back to Home</a>
                                </div>
                            </body>
                            </html>
                        `);
                        responseSent = true;
                    }
                }

                if (connection === "open") {
                    const ownerJid = Panther.user?.id;
                    if (!ownerJid) throw new Error('Connected socket has no owner JID');

                    await delay(1500);
                    await saveCreds();

                    let sessionData = null;
                    let attempts = 0;
                    const maxAttempts = 10;

                    while (attempts < maxAttempts && !sessionData) {
                        try {
                            const credsPath = path.join(sessionDir, id, "creds.json");
                            if (fs.existsSync(credsPath)) {
                                const data = fs.readFileSync(credsPath);
                                if (data && data.length > 100) {
                                    sessionData = data;
                                    break;
                                }
                            }
                            await delay(2000);
                            attempts++;
                        } catch (readError) {
                            console.error("Read error:", readError);
                            await delay(2000);
                            attempts++;
                        }
                    }

                    if (!sessionData) {
                        await cleanUpSession();
                        return;
                    }

                    try {
                        // Gzip-compressed session, text-encoded so it can be sent as a message.
                    const sessionId = sessionPrefix + zlib.gzipSync(sessionData, { level: 9 }).toString('base64');
                        let sessionSent = false;
                        let sendAttempts = 0;

                        while (sendAttempts < 5 && !sessionSent) {
                            try {
                                await sendSessionMessage(Panther, ownerJid, { sessionId, repo: BOT_REPO, channel: WA_CHANNEL, footer: MSG_FOOTER });
                                sessionSent = true;
                            } catch (sendError) {
                                console.error(`[qr:${id}] Session send attempt ${sendAttempts + 1} failed:`, sendError.message);
                                sendAttempts++;
                                if (sendAttempts < 5) await delay(3000);
                            }
                        }

                        try {
                            await Panther.groupAcceptInvite(GC_JID);
                        } catch (groupError) {
                            console.error(`[qr:${id}] Group join skipped:`, groupError.message);
                        }

                        await delay(2000);
                        await Panther.ws.close();
                    } catch (sendError) {
                        console.error("Error sending session:", sendError);
                    } finally {
                        await cleanUpSession();
                    }

                } else if (connection === "close" && lastDisconnect && lastDisconnect.error && lastDisconnect.error.output?.statusCode != 401) {
                    await delay(10000);
                    PANTHER_QR_CODE();
                }
            });
        } catch (err) {
            console.error("Main error:", err);
            if (!responseSent) {
                res.status(500).json({ code: "QR Service is Currently Unavailable" });
                responseSent = true;
            }
            await cleanUpSession();
        }
    }

    try {
        await PANTHER_QR_CODE();
    } catch (finalError) {
        console.error("Final error:", finalError);
        await cleanUpSession();
        if (!responseSent) {
            res.status(500).json({ code: "Service Error" });
        }
    }
});

module.exports = router;
