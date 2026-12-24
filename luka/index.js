const fs = require('fs');

function pantherId(num = 4) {
    let result = "";
    const characters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    for (let i = 0; i < num; i++) {
        result += characters.charAt(Math.floor(Math.random() * characters.length));
    }
    return result;
}

function generateRandomCode() {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let result = '';
    for (let i = 0; i < 8; i++) {
        result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return result;
}

async function removeFile(FilePath) {
    if (!fs.existsSync(FilePath)) return false;
    await fs.promises.rm(FilePath, { recursive: true, force: true });
    return true;
}

const safeGroupAcceptInvite = async (Panther, groupJid) => {
    if (!groupJid) return false;
    try {
        await Panther.groupAcceptInvite(groupJid);
        return true;
    } catch (error) {
        switch (error.data) {
            case 409: console.log(`Already in group: ${groupJid}`); break;
            case 400: console.log(`Invalid invite code for group: ${groupJid}`); break;
            case 403: console.log(`No permission to join group: ${groupJid}`); break;
            default:  console.error(`Group join failed for ${groupJid}:`, error.message);
        }
        return false;
    }
};

// Send the session and connection details together in one branded WhatsApp message.
// The native copy button lets the user copy the complete session ID.
async function sendSessionMessage(sock, jid, { sessionId, repo, channel, footer }) {
    const body = `SESSION ID ✅\n\n${sessionId}`;
    const copyButton = {
        name: 'cta_copy',
        buttonParamsJson: JSON.stringify({
            display_text: 'Copy Session',
            copy_code: sessionId
        })
    };
    const urlButton = (text, link) => ({
        name: 'cta_url',
        buttonParamsJson: JSON.stringify({
            display_text: text,
            url: link,
            merchant_url: link
        })
    });
    const buttons = [copyButton];
    if (repo) buttons.push(urlButton('Visit Bot Repo', repo));
    if (channel) buttons.push(urlButton('Join WaChannel', channel));

    try {
        const { sendButtons } = require('gifted-btns');
        await sendButtons(sock, jid, { text: body, footer: footer || 'POWERED BY LUKABRAND', buttons });
    } catch (err) {
        console.error('Branded session buttons failed, sending session as text:', err.message);
        const links = [repo && `Visit Bot Repo: ${repo}`, channel && `Join WaChannel: ${channel}`]
            .filter(Boolean).join('\n');
        await sock.sendMessage(jid, { text: `${body}${links ? `\n\n${links}` : ''}\n\n${footer || 'POWERED BY LUKABRAND'}` });
    }
}

module.exports = { pantherId, removeFile, generateRandomCode, safeGroupAcceptInvite, sendSessionMessage };
