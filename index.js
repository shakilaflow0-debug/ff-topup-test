const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = require('@whiskeysockets/baileys');
const pino = require('pino');
const express = require('express');
const fs = require('fs');
const path = require('path');
const https = require('https');
const config = require('./config');

const app = express();
const port = process.env.PORT || 3000;
app.get('/', (req, res) => res.send('Free Fire Top-Up Bot is Running 24/7!'));
app.listen(port, () => console.log(`Server running on port ${port}`));

// Short හෝ Long Session ID එක creds.json බවට පත් කිරීම
async function setupSession() {
    const sessionDir = path.join(__dirname, 'session_data');
    const credsPath = path.join(sessionDir, 'creds.json');

    if (!fs.existsSync(sessionDir)) {
        fs.mkdirSync(sessionDir, { recursive: true });
    }

    if (!config.sessionId || config.sessionId.trim() === "") {
        console.log('❌ config.js එකේ sessionId එක හිස්ව ඇත!');
        return;
    }

    let rawSession = config.sessionId.trim();
    if (rawSession.includes('~')) {
        rawSession = rawSession.split('~');
    } else if (rawSession.includes(';;;')) {
        rawSession = rawSession.split(';;;');
    }

    // 1. Base64 හෝ JSON දැයි බැලීම
    try {
        const decoded = Buffer.from(rawSession, 'base64').toString('utf-8');
        JSON.parse(decoded);
        fs.writeFileSync(credsPath, decoded);
        console.log('✅ Session ID (Base64) සාර්ථකව සකසන ලදී!');
        return;
    } catch (e) {
        if (rawSession.startsWith('{')) {
            fs.writeFileSync(credsPath, rawSession);
            console.log('✅ Session ID (JSON) සාර්ථකව සකසන ලදී!');
            return;
        }
    }

    // 2. Short ID එකක් නම් (Pastebin වැනි තැනකින් ලබා ගැනීම)
    console.log('⏳ Short Session ID එක පරීක්ෂා කරමින් පවතී...');
    const urls = [
        `https://pastebin.com{rawSession}`,
        `https://hastebin.com{rawSession}`
    ];

    for (const url of urls) {
        try {
            const data = await new Promise((resolve, reject) => {
                https.get(url, (res) => {
                    if (res.statusCode !== 200) return reject();
                    let body = '';
                    res.on('data', chunk => body += chunk);
                    res.on('end', () => resolve(body));
                }).on('error', reject);
            });
            JSON.parse(data);
            fs.writeFileSync(credsPath, data);
            console.log('✅ Short Session ID එක සාර්ථකව බාගත කර සකසන ලදී!');
            return;
        } catch (err) {}
    }
    console.log('⚠️ Session ID එක කියවීමට නොහැකි විය. කරුණාකර ID එකේ මුල් අකුරු කිහිපය පරීක්ෂා කරන්න.');
}

async function startBot() {
    await setupSession();
    const { state, saveCreds } = await useMultiFileAuthState('session_data');
    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
        version,
        logger: pino({ level: 'silent' }),
        auth: state,
        browser: ['Ubuntu', 'Chrome', '20.0.04']
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect } = update;
        if (connection === 'close') {
            const reason = lastDisconnect?.error?.output?.statusCode;
            console.log('❌ Connection Closed. Reason:', reason);
            if (reason !== DisconnectReason.loggedOut) {
                setTimeout(() => startBot(), 3000);
            }
        } else if (connection === 'open') {
            console.log('🎉 Bot සාර්ථකව WhatsApp වෙත සම්බන්ධ විය! දැන් වැඩ පටන් ගන්න පුළුවන්!');
        }
    });

    sock.ev.on('messages.upsert', async ({ messages }) => {
        const msg = messages;
        if (!msg.message || msg.key.fromMe) return;

        const sender = msg.key.remoteJid;
        const messageType = Object.keys(msg.message);
        const text = (messageType === 'conversation') ? msg.message.conversation :
                     (messageType === 'extendedTextMessage') ? msg.message.extendedTextMessage.text : '';
        const command = text.toLowerCase().trim();

        if (command === 'hi' || command === 'menu' || command === 'price' || command === 'hello') {
            const welcomeMsg = `ආයුබෝවන්! *${config.shopName}* වෙත සාදරයෙන් පිළිගනිමු.\n\n${config.priceList}\n\n💳 ගෙවීම් විස්තර දැනගැනීමට *bank* ලෙස type කරන්න.`;
            await sock.sendMessage(sender, { text: welcomeMsg });
        }
        else if (command === 'bank' || command === 'payment') {
            await sock.sendMessage(sender, { text: config.bankDetails });
        }
        else if (command.startsWith('order')) {
            const parts = command.split(' ');
            if (parts.length < 3) {
                await sock.sendMessage(sender, { text: '❌ වැරදි ආකාරයකි! කරුණාකර මෙලෙස එවන්න:\n*order [Package අංකය] [Player UID]*\n\nඋදාහරණ: *order 1 123456789*' });
                return;
            }
            const packageNo = parts;
            const playerUid = parts;

            const customerReply = `✅ *ඔබගේ Order එක සටහන් කරගන්නා ලදී!*\n\n📦 *Package අංකය:* ${packageNo}\n🎮 *Player UID:* ${playerUid}\n\nදැන් පහත ගිණුමට මුදල් ගෙවා Receipt එකේ Photo එකක් මෙතනට එවන්න.\n\n${config.bankDetails}`;
            await sock.sendMessage(sender, { text: customerReply });

            const ownerJid = `${config.ownerNumber}@s.whatsapp.net`;
            const adminAlert = `🔔 *අලුත් TOP-UP ORDER එකක්!* 🔔\n\n👤 *Customer:* +${sender.split('@')}\n📦 *Package:* ${packageNo}\n🎮 *UID:* ${playerUid}`;
            await sock.sendMessage(ownerJid, { text: adminAlert });
        }
        else if (messageType === 'imageMessage') {
            await sock.sendMessage(sender, { text: '📩 *ඔබගේ Receipt එක අප වෙත ලැබුණි!* අපගේ නියෝජිතයෙක් එය පරීක්ෂා කර විනාඩි කිහිපයකින් Diamonds ලබා දෙනු ඇත. රැඳී සිටින්න.' });

            const ownerJid = `${config.ownerNumber}@s.whatsapp.net`;
            await sock.sendMessage(ownerJid, { text: `📸 *PAYMENT RECEIPT ලැබුණි!*\n\n👤 *Customer:* +${sender.split('@')}\nකරුණාකර Chat එක පරීක්ෂා කර Top-up එක සම්පූර්ණ කරන්න.` });
        }
    });
}

startBot();
