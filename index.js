const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = require('@whiskeysockets/baileys');
const pino = require('pino');
const express = require('express');
const qrcode = require('qrcode-terminal');
const config = require('./config');

const app = express();
const port = process.env.PORT || 3000;
app.get('/', (req, res) => res.send('Free Fire Top-Up Bot is Running 24/7!'));
app.listen(port, () => console.log(`Server running on port ${port}`));

async function startBot() {
    try {
        console.log('⏳ WhatsApp වෙත සම්බන්ධ වෙමින් පවතී...');
        const { state, saveCreds } = await useMultiFileAuthState('session_data');
        const { version } = await fetchLatestBaileysVersion();

        const sock = makeWASocket({
            version,
            logger: pino({ level: 'error' }),
            auth: state,
            browser: ['Ubuntu', 'Chrome', '20.0.04']
        });

        sock.ev.on('creds.update', saveCreds);

        sock.ev.on('connection.update', (update) => {
            const { connection, lastDisconnect, qr } = update;
            
            if (qr) {
                console.log('\n👇 පහත QR Code එක ඔයාගේ WhatsApp වලින් Scan කරන්න 👇\n');
                qrcode.generate(qr, { small: true });
            }

            if (connection === 'close') {
                const reason = lastDisconnect?.error?.output?.statusCode;
                console.log('❌ Connection closed. Reason:', reason);
                if (reason !== DisconnectReason.loggedOut) {
                    setTimeout(() => startBot(), 3000);
                }
            } else if (connection === 'open') {
                console.log('✅ Bot සාර්ථකව WhatsApp වෙත සම්බන්ධ විය!');
            }
        });

        sock.ev.on('messages.upsert', async ({ messages }) => {
            const msg = messages[0];
            if (!msg.message || msg.key.fromMe) return;

            const sender = msg.key.remoteJid;
            const messageType = Object.keys(msg.message)[0];
            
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

                const packageNo = parts[1];
                const playerUid = parts[2];

                const customerReply = `✅ *ඔබගේ Order එක සටහන් කරගන්නා ලදී!*\n\n📦 *Package අංකය:* ${packageNo}\n🎮 *Player UID:* ${playerUid}\n\nදැන් පහත ගිණුමට මුදල් ගෙවා Receipt එකේ Photo එකක් මෙතනට එවන්න.\n\n${config.bankDetails}`;
                await sock.sendMessage(sender, { text: customerReply });

                const ownerJid = `${config.ownerNumber}@s.whatsapp.net`;
                const adminAlert = `🔔 *අලුත් TOP-UP ORDER එකක්!* 🔔\n\n👤 *Customer:* +${sender.split('@')[0]}\n📦 *Package:* ${packageNo}\n🎮 *UID:* ${playerUid}`;
                await sock.sendMessage(ownerJid, { text: adminAlert });
            }
            else if (messageType === 'imageMessage') {
                await sock.sendMessage(sender, { text: '📩 *ඔබගේ Receipt එක අප වෙත ලැබුණි!* අපගේ නියෝජිතයෙක් එය පරීක්ෂා කර විනාඩි කිහිපයකින් Diamonds ලබා දෙනු ඇත. රැඳී සිටින්න.' });

                const ownerJid = `${config.ownerNumber}@s.whatsapp.net`;
                await sock.sendMessage(ownerJid, { text: `📸 *PAYMENT RECEIPT ලැබුණි!*\n\n👤 *Customer:* +${sender.split('@')[0]}\nකරුණාකර Chat එක පරීක්ෂා කර Top-up එක සම්පූර්ණ කරන්න.` });
            }
        });
    } catch (err) {
        console.error('Bot Error:', err);
    }
}

startBot();
