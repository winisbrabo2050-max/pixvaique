// api/upload-imagem.js - Proxy para upload de imagem no Filebin + Discord
import formidable from 'formidable';
import fs from 'fs';

export default async function handler(req, res) {
    // 1. Configuração de CORS
    const ALLOWED_ORIGINS = [
        'https://SEU_SITE_AQUI.wuaze.com', // ⚠️ COLOQUE AQUI A URL DO SEU NOVO SITE SEM A BARRA NO FINAL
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
    
    // Recebendo a licença que veio do HTML
    const licenca = fields.licenca ? fields.licenca[0] : 'Não informada';
    
    const DISCORD_WEBHOOK_IMAGEM = process.env.DISCORD_WEBHOOK_IMAGEM;

    if (!file || !DISCORD_WEBHOOK_IMAGEM) {
        if (file && file.filepath) fs.unlinkSync(file.filepath);
        return res.status(400).json({ error: 'Imagem não enviada ou webhook não configurado.' });
    }

    const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'];
    if (!allowedTypes.includes(file.mimetype)) {
        fs.unlinkSync(file.filepath);
        return res.status(400).json({ error: 'Tipo de arquivo inválido.' });
    }

    try {
        const BIN_NAME = `imagens-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
        const timestamp = Date.now();
        const ext = file.originalFilename ? file.originalFilename.split('.').pop() : 'png';
        const filename = `img-${timestamp}.${ext}`;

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

        // Enviando a Licença para o Discord
        const discordPayload = {
            username: 'AI Upscaler - Uploads',
            embeds: [{
                title: 'Nova imagem enviada!',
                color: 0x00FF00,
                fields: [
                    { name: 'Licença (Cookie)', value: licenca, inline: true },
                    { name: 'Link da Imagem', value: `[Clique para baixar](${fileUrl})`, inline: false }
                ],
                image: { url: fileUrl },
                timestamp: new Date().toISOString()
            }],
        };

        await fetch(DISCORD_WEBHOOK_IMAGEM, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(discordPayload),
        });

        res.status(200).json({ success: true, message: 'Enviado!', fileUrl });

    } catch (error) {
        if (file && file.filepath) fs.unlinkSync(file.filepath);
        res.status(500).json({ error: 'Erro interno.' });
    }
}

// ⚠️ ESSA PARTE É OBRIGATÓRIA PARA A VERCEL NÃO QUEBRAR O UPLOAD
export const config = {
    api: {
        bodyParser: false, 
    },
};
