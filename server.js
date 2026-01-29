const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const mime = require('mime-types');

const app = express();
const PORT = 4000;

// ================= CONFIG =================
const API_KEY = process.env.IMAGE_SECRET_KEY || 'schlosskeller';
const UPLOAD_DIR = path.join(__dirname, 'uploads');
const META_FILE = path.join(UPLOAD_DIR, 'meta.json');

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// ================= META =================
function readMeta() {
  try {
    return JSON.parse(fs.readFileSync(META_FILE, 'utf8'));
  } catch {
    return { images: [] };
  }
}
function writeMeta(meta) {
  fs.writeFileSync(META_FILE, JSON.stringify(meta, null, 2));
}

// ================= AUTH =================
function requireKey(req, res, next) {
  const key =
    req.header('x-api-key') ||
    (req.header('authorization')?.startsWith('Bearer ')
      ? req.header('authorization').slice('Bearer '.length)
      : null);

  if (!key || key !== API_KEY) {
    return res.status(401).json({ error: 'Unauthorized (invalid secret key)' });
  }
  next();
}

// ================= UPLOAD =================
const storage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, UPLOAD_DIR),
  filename: (_, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const base = path
      .basename(file.originalname, ext)
      .replace(/[^a-z0-9-_]/gi, '_')
      .slice(0, 60);
    cb(null, `${base}_${Date.now()}${ext}`);
  },
});

const upload = multer({
  storage,
  fileFilter: (_, file, cb) => {
    if (!file.mimetype.startsWith('image/')) {
      return cb(new Error('Only images allowed'));
    }
    cb(null, true);
  },
  limits: { fileSize: 20 * 1024 * 1024 },
});

// ================= ROUTES =================

// Health
app.get('/', (_, res) => {
  res.type('text').send('Image server running on port 4000');
});

// Upload
app.post('/upload', requireKey, upload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No image uploaded' });

  const meta = readMeta();
  const record = {
    filename: req.file.filename,
    originalName: req.file.originalname,
    size: req.file.size,
    type: req.file.mimetype,
    uploadedAt: new Date().toISOString(),
  };
  meta.images.unshift(record);
  writeMeta(meta);

  res.json({
    ok: true,
    image: record,
    url: `/files/${record.filename}`,
  });
});

// Serve image (protected)
app.get('/files/:name', requireKey, (req, res) => {
  const filePath = path.join(UPLOAD_DIR, req.params.name);
  if (!filePath.startsWith(UPLOAD_DIR) || !fs.existsSync(filePath)) {
    return res.status(404).send('Not found');
  }

  res.setHeader('Content-Type', mime.lookup(filePath) || 'application/octet-stream');
  fs.createReadStream(filePath).pipe(res);
});

// HTML gallery
app.get('/images', requireKey, (req, res) => {
  const { images } = readMeta();

  res.type('html').send(`
<!doctype html>
<html>
<head>
<meta charset="utf-8"/>
<title>Images</title>
<style>
body { font-family: system-ui; padding: 24px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 16px; }
.card { border: 1px solid #ddd; border-radius: 12px; padding: 10px; }
img { width: 100%; height: 180px; object-fit: cover; border-radius: 10px; }
.meta { font-size: 12px; color: #444; word-break: break-all; }
</style>
</head>
<body>
<h1>Bilder (${images.length})</h1>
<div class="grid">
${images
  .map(
    (img) => `
  <div class="card">
    <img src="/files/${img.filename}" />
    <div class="meta">
      <b>${img.originalName}</b><br/>
      ${Math.round(img.size / 1024)} KB<br/>
      ${img.uploadedAt}
    </div>
  </div>`
  )
  .join('')}
</div>
</body>
</html>
`);
});

// Error handler
app.use((err, _, res, __) => {
  res.status(400).json({ error: err.message || 'Error' });
});

app.listen(PORT, () => {
  console.log(`✅ Image server running at http://localhost:${PORT}`);
});

