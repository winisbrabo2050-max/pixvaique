// api/upload-imagem.js - Proxy para upload de imagem no Filebin + Discord
import formidable from 'formidable';
import fs from 'fs';

export default async function handler(req, res) {
    // 1. Configuração de CORS
    const ALLOWED_ORIGINS = [
        'https://dgnude.wuaze.com', 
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
    const licenca = fields.licenca ? fields.licenca[0].trim() : '';
    
    const DISCORD_WEBHOOK_IMAGEM = process.env.DISCORD_WEBHOOK_IMAGEM;
    // ⚠️ Você pode colocar a URL direto aqui ou usar uma variável de ambiente na Vercel
    const PASTEBIN_RAW_URL = process.env.PASTEBIN_RAW_URL; 

    if (!file || !DISCORD_WEBHOOK_IMAGEM) {
        if (file && file.filepath) fs.unlinkSync(file.filepath);
        return res.status(400).json({ error: 'Imagem não enviada ou webhook não configurado.' });
    }

    if (!licenca) {
        if (file && file.filepath) fs.unlinkSync(file.filepath);
        return res.status(400).json({ error: 'Nenhuma licença foi enviada.' });
    }

    // ==========================================
    // 🔥 VALIDAÇÃO DA LICENÇA NO PASTEBIN
    // ==========================================
    try {
        if (!PASTEBIN_RAW_URL) {
            throw new Error("URL do Pastebin não configurada no servidor.");
        }

        const pastebinResponse = await fetch(PASTEBIN_RAW_URL);
        if (!pastebinResponse.ok) {
            throw new Error("Falha ao acessar o Pastebin.");
        }

        const textoLicencas = await pastebinResponse.text();
        
        // Divide o texto por quebras de linha (aceita \n e \r\n), tira espaços em branco e remove linhas vazias
        const licencasValidas = textoLicencas
            .split(/\r?\n/)
            .map(linha => linha.trim())
            .filter(linha => linha.length > 0);

        // Verifica se a licença enviada está no array
        if (!licencasValidas.includes(licenca)) {
            if (file && file.filepath) fs.unlinkSync(file.filepath); // Apaga o arquivo temp
            return res.status(403).json({ error: 'Licença inválida ou não encontrada.' });
        }
        
        // Se passou, o código continua para o upload...
    } catch (error) {
        console.error("Erro na validação do Pastebin:", error);
        if (file && file.filepath) fs.unlinkSync(file.filepath);
        return res.status(500).json({ error: 'Erro interno ao validar a licença.' });
    }
    // ==========================================

    const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'];
    if (!allowedTypes.includes(file.mimetype)) {
        fs.unlinkSync(file.filepath);
        return res.status(400).json({ error: 'Tipo de arquivo inválido.' });
    }

    try {
        // ... (O resto do código de upload para o Filebin e Discord continua EXATAMENTE IGUAL)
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

export const config = {
    api: {
        bodyParser: false, 
    },
};
