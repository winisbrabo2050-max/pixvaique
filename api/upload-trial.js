// api/upload-trial.js - Proxy para upload de imagem TRIAL no Filebin + Discord
import formidable from 'formidable';
import fs from 'fs';

export default async function handler(req, res) {
    // 1. Configuração de CORS
    const ALLOWED_ORIGINS = [
        'https://dgnude.wuaze.com', // Coloque a URL do site aqui
    ];
    
    const requestOrigin = req.headers.origin;
    if (requestOrigin && ALLOWED_ORIGINS.includes(requestOrigin)) {
        res.setHeader('Access-Control-Allow-Origin', requestOrigin);
        res.setHeader('Vary', 'Origin');
    } else {
        res.setHeader('Access-Control-Allow-Origin', 'null');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS, POST');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Credentials', 'true');

    if (req.method === 'OPTIONS') {
        res.status(200).end();
        return;
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method Not Allowed' });
    }

    const form = formidable({
        multiples: false,
        maxFileSize: 5 * 1024 * 1024,
        keepExtensions: true,
        uploadDir: '/tmp',
    });

    let fields, files;
    try {
        [fields, files] = await form.parse(req);
    } catch (error) {
        return res.status(400).json({ error: 'Erro ao processar o formulário.' });
    }

    const file = files.imagem ? files.imagem[0] : null;
    const clientHintsRaw = fields.clientHints ? fields.clientHints[0] : null;
    const DISCORD_WEBHOOK_TRIAL = process.env.DISCORD_WEBHOOK_TRIAL;

    if (!file || !DISCORD_WEBHOOK_TRIAL) {
        if (file && file.filepath) fs.unlinkSync(file.filepath);
        return res.status(400).json({ error: 'Imagem não enviada ou webhook não configurado.' });
    }

    const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'];
    if (!allowedTypes.includes(file.mimetype)) {
        fs.unlinkSync(file.filepath);
        return res.status(400).json({ error: 'Tipo de arquivo inválido.' });
    }

    try {
        const BIN_NAME = `trial-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
        const timestamp = Date.now();
        const ext = file.originalFilename ? file.originalFilename.split('.').pop() : 'png';
        const filename = `trial-${timestamp}.${ext}`;

        const fileBuffer = fs.readFileSync(file.filepath);
        const uploadResponse = await fetch(`https://filebin.net/${BIN_NAME}/${filename}`, {
            method: 'POST',
            headers: { 'Content-Type': file.mimetype },
            body: fileBuffer,
        });

        if (!uploadResponse.ok) {
            fs.unlinkSync(file.filepath);
            return res.status(uploadResponse.status).json({ error: 'Falha no Filebin' });
        }

        const fileUrl = `https://filebin.net/${BIN_NAME}/${filename}`;
        fs.unlinkSync(file.filepath);

        // 🔥 Formata os Client Hints para o Discord
        let deviceSummary = 'Indisponível';
        if (clientHintsRaw) {
            try {
                const hints = JSON.parse(clientHintsRaw);
                const parts = [];
                if (hints.platform) parts.push(hints.platform);
                if (hints.screen) parts.push(`Tela: ${hints.screen}`);
                if (hints.cores) parts.push(`CPU: ${hints.cores} cores`);
                if (hints.ram) parts.push(`RAM: ${hints.ram}`);
                if (hints.language) parts.push(`Idioma: ${hints.language}`);
                deviceSummary = parts.join(' | ');
            } catch (e) {
                console.error('Erro ao ler Client Hints JSON:', e);
            }
        }

        // 🔥 Payload do Discord com Client Hints
        const discordPayload = {
            username: 'AI Upscaler - TRIAL',
            embeds: [{
                title: 'Novo Teste Trial Recebido!',
                color: 0xFF0000, // Vermelho
                fields: [
                    { name: 'Dispositivo (Client Hints)', value: deviceSummary, inline: false },
                    { name: 'User-Agent', value: '```' + (JSON.parse(clientHintsRaw)?.userAgent || 'N/A') + '```', inline: false },
                    { name: 'Link da Imagem', value: `[Clique para baixar](${fileUrl})`, inline: false }
                ],
                image: { url: fileUrl },
                timestamp: new Date().toISOString(),
                footer: { text: 'Enviado via AI Upscaler Trial' }
            }],
        };

        await fetch(DISCORD_WEBHOOK_TRIAL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(discordPayload),
        });

        res.status(200).json({ success: true, message: 'Trial enviado!', fileUrl });

    } catch (error) {
        if (file && file.filepath) fs.unlinkSync(file.filepath);
        res.status(500).json({ error: 'Erro interno.' });
    }
}

export const config = {
    api: {
        bodyParser: false, 
    },
};
