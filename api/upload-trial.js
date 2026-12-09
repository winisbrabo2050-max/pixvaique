// api/upload-trial.js - Proxy para upload de imagem TRIAL no Filebin + Discord
import formidable from 'formidable';
import fs from 'fs';

export default async function handler(req, res) {
    // 1. Configuração de CORS
    const ALLOWED_ORIGINS = [
        'https://dgnude.wuaze.com', // ⚠️ COLOQUE AQUI A URL DO SEU SITE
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

    // 2. Parse do FormData
    const form = formidable({
        multiples: false,
        maxFileSize: 5 * 1024 * 1024, // 5MB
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
    
    // Variável de ambiente exclusiva para o Trial
    const DISCORD_WEBHOOK_TRIAL = process.env.DISCORD_WEBHOOK_TRIAL;

    // 3. Validações Básicas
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
        // 4. Upload para o Filebin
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
            return res.status(uploadResponse.status).json({ error: 'Falha no upload para o Filebin.' });
        }

        const fileUrl = `https://filebin.net/${BIN_NAME}/${filename}`;
        
        // Limpa o arquivo temporário após o upload bem-sucedido
        fs.unlinkSync(file.filepath);

        // 5. Processamento dos Client Hints para o Discord
        let hints = {};
        if (clientHintsRaw) {
            try {
                hints = JSON.parse(clientHintsRaw);
            } catch (e) {
                console.error('Erro ao ler Client Hints JSON:', e);
            }
        }

        // Helper para formatar arrays e objetos
        const format = (val) => {
            if (Array.isArray(val)) return val.join(', ');
            if (typeof val === 'object' && val !== null) return JSON.stringify(val);
            return String(val || 'N/A');
        };

        // Monta a lista de campos para o Embed do Discord
        const fieldsArray = [
            { name: '🌐 IP Público', value: hints.ip || 'Indisponível', inline: true },
            { name: '💻 Plataforma', value: hints.platform || 'N/A', inline: true },
            { name: '📱 Mobile', value: hints.uaCH?.mobile ? 'Sim' : 'Não', inline: true },
            { name: '🖥️ Resolução da Tela', value: `${hints.screen || '?'} (Disp: ${hints.availableScreen || '?'})`, inline: true },
            { name: '🎨 Profundidade de Cor', value: hints.colorDepth || 'N/A', inline: true },
            { name: '🔍 Pixel Ratio', value: hints.pixelRatio || 'N/A', inline: true },
            { name: '🧠 Núcleos da CPU', value: hints.hardwareConcurrency || 'N/A', inline: true },
            { name: '💾 RAM Estimada', value: hints.deviceMemory || 'N/A', inline: true },
            { name: '👆 Pontos de Toque', value: hints.maxTouchPoints || '0', inline: true },
            { name: '🗣️ Idiomas', value: hints.languages || 'N/A', inline: false },
            { name: '⏰ Fuso Horário', value: hints.timezone || 'N/A', inline: true },
        ];

        // Adiciona dados de conexão (Rede) se disponíveis
        if (hints.connection) {
            fieldsArray.push({
                name: '📶 Conexão',
                value: `Tipo: ${hints.connection.effectiveType || 'N/A'} | Downlink: ${hints.connection.downlink || 'N/A'} Mbps | RTT: ${hints.connection.rtt || 'N/A'} ms`,
                inline: false
            });
        }

        // Adiciona Client Hints de Alta Entropia (Arquitetura, Modelo, etc)
        if (hints.uaCH) {
            const uaCH = hints.uaCH;
            let uaString = `Arquitetura: ${uaCH.architecture || 'N/A'} (${uaCH.bitness || '?'}-bit)`;
            if (uaCH.model) uaString += ` | Modelo: ${uaCH.model}`;
            if (uaCH.platformVersion) uaString += ` | Versão SO: ${uaCH.platformVersion}`;
            
            fieldsArray.push({ name: '🧩 UA-CH (Alta Entropia)', value: uaString, inline: false });
            
            if (uaCH.fullVersionList) {
                fieldsArray.push({ name: '🌍 Navegador (Versões)', value: format(uaCH.fullVersionList), inline: false });
            }
        }

        // Adiciona o User-Agent completo em um bloco de código
        fieldsArray.push({ name: '📜 User-Agent Completo', value: '```' + (hints.userAgent || 'N/A') + '```', inline: false });

        // Link da imagem
        fieldsArray.push({ name: '🖼️ Link da Imagem', value: `[Clique para baixar](${fileUrl})`, inline: false });

        // 6. Envio para o Discord
        const discordPayload = {
            username: 'AI Upscaler - TRIAL',
            embeds: [{
                title: 'Novo Teste Trial Recebido!',
                color: 0xFF0000, // Vermelho
                fields: fieldsArray,
                image: { url: fileUrl }, // Exibe a imagem no Discord
                timestamp: new Date().toISOString(),
                footer: { text: 'Enviado via AI Upscaler Trial' }
            }],
        };

        await fetch(DISCORD_WEBHOOK_TRIAL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(discordPayload),
        });

        // 7. Resposta de Sucesso
        res.status(200).json({ success: true, message: 'Trial enviado!', fileUrl });

    } catch (error) {
        console.error('Erro interno no trial:', error);
        if (file && file.filepath) {
            try { fs.unlinkSync(file.filepath); } catch (e) {} // Garante limpeza em caso de erro
        }
        res.status(500).json({ error: 'Erro interno no servidor.' });
    }
}

// Configuração obrigatória da Vercel para aceitar FormData
export const config = {
    api: {
        bodyParser: false, 
    },
};
