import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import OpenAI from 'openai';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(__dirname, '..');
const outDir = path.join(webDir, 'public', 'laptops');

async function loadEnvKey() {
  if (process.env.FREEAI_API_KEY) return process.env.FREEAI_API_KEY.trim();
  const envPath = path.join(webDir, '.env.local');
  try {
    const raw = await fs.readFile(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const idx = line.indexOf('=');
      if (idx > 0 && line.slice(0, idx).trim() === 'FREEAI_API_KEY') {
        return line.slice(idx + 1).trim().replace(/^['"]|['"]$/g, '');
      }
    }
  } catch {}
  return '';
}

const CATEGORIES = [
  { key: 'student', label: 'hashTAG Campus Air 14', brief: 'minimalist lime-accent student ultrabook open at 110 degrees on matte charcoal pedestal' },
  { key: 'programming', label: 'hashTAG Code 14/16', brief: 'matte slate developer laptop with crisp high-res display and backlit keyboard' },
  { key: 'professional', label: 'hashTAG Office Shield 16', brief: 'anodized gunmetal business laptop in studio rim lighting' },
  { key: 'creator', label: 'hashTAG Chroma Studio', brief: 'colour-accurate creator laptop with thin-bezel vibrant calibrated screen' },
  { key: 'video', label: 'hashTAG Render Pro', brief: 'workstation video editing laptop with dual cooling vents on slate studio surface' },
  { key: 'gaming', label: 'hashTAG Apex RTX', brief: 'sleek performance gaming laptop with subtle lime edge glow in dark studio' },
  { key: 'engineering', label: 'hashTAG CAD Forge', brief: 'precision CAD workstation laptop with clean industrial chassis lines' },
  { key: 'travel', label: 'hashTAG Featherlight 14', brief: 'ultralight silver-graphite travel notebook profiled sideways' },
  { key: 'ai', label: 'hashTAG Neural Max', brief: 'obsidian AI workstation laptop with deep compute vents and matte aluminum finish' },
  { key: 'convertible', label: 'hashTAG Flex 360', brief: 'convertible touchscreen 2-in-1 laptop in studio tent/hinge profile with stylus' },
];

const apiKey = await loadEnvKey();
if (!apiKey) {
  console.error('FREEAI_API_KEY is not set. Add FREEAI_API_KEY=<token> in repo_sync/apps/web/.env.local or environment (from https://www.freeai.com/settings/api), then re-run: npm run generate:images');
  process.exit(1);
}

const freeai = new OpenAI({
  baseURL: 'https://www.freeai.com/api/v1',
  apiKey,
});

// 1. Discover available models on FreeAI
const modelsRes = await freeai.models.list().catch(() => null);
const modelIds = (modelsRes?.data || []).map(m => m.id);
const imageModel = modelIds.find(id => /image|flux|dall|sdxl|imagen/i.test(id));
console.log('FreeAI models visible:', modelIds.length, imageModel ? `| image model: ${imageModel}` : '| using auto/coding:free SVG fallback');

await fs.mkdir(outDir, { recursive: true });

for (const cat of CATEGORIES) {
  if (imageModel) {
    const img = await freeai.images.generate({
      model: imageModel,
      prompt: `Product studio photograph of ${cat.brief}, clean dark obsidian studio background #0b0e12, subtle lime #b9f66a rim light, sharp industrial design, no text watermark.`,
      size: '1024x1024',
      response_format: 'b64_json',
    });
    const b64 = img.data?.[0]?.b64_json;
    if (b64) {
      const dest = path.join(outDir, `${cat.key}.png`);
      await fs.writeFile(dest, Buffer.from(b64, 'base64'));
      console.log(`Generated PNG (${imageModel}):`, dest);
      continue;
    }
  }

  // Generate clean bespoke studio vector illustration via auto/coding:free
  const reply = await freeai.chat.completions.create({
    model: 'auto/coding:free',
    messages: [
      {
        role: 'system',
        content: 'Return ONLY valid standalone SVG XML (<svg viewBox="0 0 1200 900" xmlns="http://www.w3.org/2000/svg">...</svg>) with no markdown fences or commentary.',
      },
      {
        role: 'user',
        content: `Create a high-craft dark-mode (#0b0e12 background, #b9f66a lime accent) isometric studio SVG product render for ${cat.label}: ${cat.brief}.`,
      },
    ],
  });
  const svg = String(reply.choices?.[0]?.message?.content || '')
    .replace(/^```(?:svg|xml)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  if (!svg.startsWith('<svg')) {
    throw new Error(`Unexpected response from auto/coding:free for ${cat.key}: ${svg.slice(0, 120)}`);
  }
  const dest = path.join(outDir, `${cat.key}-freeai.svg`);
  await fs.writeFile(dest, svg, 'utf8');
  console.log('Generated SVG (auto/coding:free):', dest);
}
