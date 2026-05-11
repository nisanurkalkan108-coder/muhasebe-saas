const express = require('express');
const cors = require('cors');
const Groq = require('groq-sdk');
const Database = require('better-sqlite3');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
const db = new Database('muhasebe.db');

db.exec(`
  CREATE TABLE IF NOT EXISTS kullanicilar (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ad TEXT, email TEXT UNIQUE, sifre TEXT
  );
  CREATE TABLE IF NOT EXISTS islemler (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kullanici_id INTEGER, gelir REAL, gider REAL, karZarar REAL, analiz TEXT,
    tarih TEXT DEFAULT (datetime('now'))
  );
`);

const SECRET = 'muhasebe2024';

function auth(req, res, next) {
  try { req.user = jwt.verify(req.headers['authorization'], SECRET); next(); }
  catch { res.status(401).json({ hata: 'Giris gerekli' }); }
}

app.get('/', (req, res) => res.json({ mesaj: 'calisiyor' }));

app.post('/kayit', async (req, res) => {
  try {
    const { ad, email, sifre } = req.body;
    const hash = await bcrypt.hash(sifre, 10);
    db.prepare('INSERT INTO kullanicilar (ad,email,sifre) VALUES (?,?,?)').run(ad, email, hash);
    res.json({ mesaj: 'Kayit basarili' });
  } catch(e) { res.status(400).json({ hata: 'Email zaten kayitli' }); }
});

app.post('/giris', async (req, res) => {
  try {
    const { email, sifre } = req.body;
    const k = db.prepare('SELECT * FROM kullanicilar WHERE email=?').get(email);
    if (!k) return res.status(400).json({ hata: 'Kullanici bulunamadi' });
    if (!await bcrypt.compare(sifre, k.sifre)) return res.status(400).json({ hata: 'Sifre yanlis' });
    const token = jwt.sign({ id: k.id, ad: k.ad }, SECRET);
    res.json({ token, ad: k.ad });
  } catch(e) { res.status(500).json({ hata: e.message }); }
});

app.post('/analiz', auth, async (req, res) => {
  try {
    const { gelir, gider } = req.body;
    const karZarar = gelir - gider;
    const c = await groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      messages: [{ role: 'user', content: 'Muhasebe uzmanı olarak Turkce analiz yap. Gelir:' + gelir + ' Gider:' + gider + ' Kar/Zarar:' + karZarar }]
    });
    const analiz = c.choices[0].message.content;
    db.prepare('INSERT INTO islemler (kullanici_id,gelir,gider,karZarar,analiz) VALUES (?,?,?,?,?)').run(req.user.id, gelir, gider, karZarar, analiz);
    res.json({ karZarar, analiz });
  } catch(e) { res.status(500).json({ hata: e.message }); }
});

app.get('/islemler', auth, (req, res) => {
  res.json(db.prepare('SELECT * FROM islemler WHERE kullanici_id=? ORDER BY tarih DESC').all(req.user.id));
});

app.listen(4000, () => console.log('Sunucu 4000 portunda calisiyor'));