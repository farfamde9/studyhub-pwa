// server.js - Study Scheduler with Twilio OTP (environment variables required)
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const bodyParser = require('body-parser');

// Twilio client (only used if env vars provided)
let twilioClient = null;
if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) {
  try {
    const Twilio = require('twilio');
    twilioClient = Twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
    console.log('Twilio client initialized.');
  } catch(e){ console.warn('Twilio module not available or failed to initialize.'); }
} else {
  console.log('Twilio not configured. OTP will run in simulation mode.');
}

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, 'public')));

// Simple JSON file storage (not for production)
const DB = {
  users: path.join(__dirname, 'data', 'users.json'),
  events: path.join(__dirname, 'data', 'events.json'),
  messages: path.join(__dirname, 'data', 'messages.json'),
  classes: path.join(__dirname, 'data', 'classes.json'),
  attendance: path.join(__dirname, 'data', 'attendance.json')
};
function ensureDataFiles(){
  const dir = path.join(__dirname,'data'); if(!fs.existsSync(dir)) fs.mkdirSync(dir);
  for (const k of Object.keys(DB)) {
    if (!fs.existsSync(DB[k])) fs.writeFileSync(DB[k], JSON.stringify([]));
  }
}
ensureDataFiles();
function read(file){ return JSON.parse(fs.readFileSync(file)); }
function write(file, data){ fs.writeFileSync(file, JSON.stringify(data, null, 2)); }

// Multer for file uploads
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir);
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => cb(null, Date.now() + '-' + file.originalname.replace(/\s+/g,'_'))
});
const upload = multer({ storage });

// --- OTP handling ---
const otps = new Map(); // phone -> { code, expiresAt }
function generateCode(){ return Math.floor(100000 + Math.random()*900000).toString(); }
function sendSmsWithTwilio(to, body){
  if(!twilioClient) return Promise.reject(new Error('Twilio not configured'));
  return twilioClient.messages.create({ body, from: process.env.TWILIO_FROM, to });
}

app.post('/api/send-otp', async (req,res)=>{
  const { phone } = req.body;
  if(!phone) return res.status(400).json({error:'missing phone'});
  const code = generateCode();
  const expiresAt = Date.now() + 5*60*1000; // 5 minutes
  otps.set(phone, { code, expiresAt });
  if (twilioClient) {
    try {
      await sendSmsWithTwilio(phone, `رمز التحقق الخاص بك: ${code}`);
      return res.json({ ok:true, note:'OTP sent via SMS' });
    } catch(e){
      console.error('Twilio send error', e);
      // fallback to simulated response
      return res.status(500).json({ error: 'Failed to send SMS via Twilio', detail: e.message });
    }
  } else {
    // simulation for demo: return code in response (REMOVE in production)
    console.log('Simulated OTP for', phone, code);
    return res.json({ ok:true, debugCode: code, note: 'debugCode only for demo. Do not use in production.' });
  }
});

app.post('/api/verify-otp', (req,res)=>{
  const { phone, code, name, role } = req.body;
  if(!phone || !code) return res.status(400).json({error:'missing fields'});
  const entry = otps.get(phone);
  if(!entry || entry.code !== code || entry.expiresAt < Date.now()) return res.status(400).json({ error: 'invalid or expired code' });
  // create or update user
  const users = read(DB.users);
  let user = users.find(u => u.phone === phone);
  if (!user) {
    user = { id: uuidv4(), name: name || 'User', phone, role: role || 'student', createdAt: new Date().toISOString() };
    users.push(user);
  } else {
    user.name = name || user.name;
    user.role = role || user.role;
  }
  write(DB.users, users);
  otps.delete(phone);
  res.json({ ok:true, user });
});

// --- Events CRUD ---
app.get('/api/events', (req,res)=>{
  const evs = read(DB.events);
  res.json(evs);
});
app.post('/api/events', upload.single('attachment'), (req,res)=>{
  const evs = read(DB.events);
  const ev = req.body;
  ev.id = uuidv4();
  ev.createdAt = new Date().toISOString();
  if (req.file) { ev.attachment = '/uploads/' + path.basename(req.file.path); }
  evs.push(ev);
  write(DB.events, evs);
  res.json(ev);
});
app.put('/api/events/:id', upload.single('attachment'), (req,res)=>{
  const id = req.params.id;
  const evs = read(DB.events);
  const idx = evs.findIndex(x=>x.id===id);
  if(idx<0) return res.status(404).json({error:'not found'});
  const updated = Object.assign(evs[idx], req.body);
  if(req.file) updated.attachment = '/uploads/' + path.basename(req.file.path);
  evs[idx] = updated;
  write(DB.events, evs);
  res.json(updated);
});
app.delete('/api/events/:id',(req,res)=>{
  let evs = read(DB.events);
  evs = evs.filter(x=>x.id!==req.params.id);
  write(DB.events, evs);
  res.json({ ok:true });
});

// --- Classes (teacher dashboard) ---
app.get('/api/classes', (req,res)=>{ res.json(read(DB.classes)); });
app.post('/api/classes', (req,res)=>{ const classes = read(DB.classes); const c = req.body; c.id = uuidv4(); c.createdAt = new Date().toISOString(); classes.push(c); write(DB.classes, classes); res.json(c); });
app.put('/api/classes/:id',(req,res)=>{ const classes = read(DB.classes); const idx = classes.findIndex(x=>x.id===req.params.id); if(idx<0) return res.status(404).json({error:'not found'}); classes[idx] = Object.assign(classes[idx], req.body); write(DB.classes, classes); res.json(classes[idx]); });
app.delete('/api/classes/:id',(req,res)=>{ let classes = read(DB.classes); classes = classes.filter(x=>x.id!==req.params.id); write(DB.classes, classes); res.json({ ok:true }); });

// --- Attendance (simple records) ---
app.post('/api/attendance', (req,res)=>{ const att = read(DB.attendance); const rec = req.body; rec.id = uuidv4(); rec.ts = new Date().toISOString(); att.push(rec); write(DB.attendance, att); res.json(rec); });
app.get('/api/attendance', (req,res)=>{ res.json(read(DB.attendance)); });

// Serve uploaded files
app.use('/uploads', express.static(uploadDir));

// --- Messages (persistent chat per room) ---
app.get('/api/messages/:roomId', (req,res)=>{
  const all = read(DB.messages);
  const roomId = req.params.roomId;
  const msgs = all.filter(m => m.roomId === roomId).slice(-500);
  res.json(msgs);
});

// --- WebSocket: signaling + chat ---
const rooms = new Map(); // roomId -> Set(ws)
function broadcastToRoom(roomId, data, exclude){
  const set = rooms.get(roomId);
  if(!set) return;
  for (const client of set) {
    if (client !== exclude && client.readyState === WebSocket.OPEN) client.send(JSON.stringify(data));
  }
}

wss.on('connection', ws => {
  ws.id = uuidv4();
  ws.roomId = null;
  ws.displayName = 'Guest';

  ws.on('message', message => {
    try {
      const msg = JSON.parse(message.toString());
      if (msg.type === 'join') {
        const { roomId, displayName } = msg;
        ws.roomId = roomId;
        ws.displayName = displayName || ws.displayName;
        if (!rooms.has(roomId)) rooms.set(roomId, new Set());
        rooms.get(roomId).add(ws);
        // notify others
        broadcastToRoom(roomId, { type:'peer-join', id: ws.id, displayName: ws.displayName }, ws);
        // send existing peers list
        const peers = Array.from(rooms.get(roomId)).filter(c => c !== ws).map(c => ({id: c.id, displayName: c.displayName}));
        ws.send(JSON.stringify({ type:'peers', peers }));
      } else if (msg.type === 'signal') {
        const { to, data } = msg;
        const set = rooms.get(ws.roomId) || new Set();
        for (const client of set) {
          if (client.id === to && client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify({ type:'signal', from: ws.id, data }));
            break;
          }
        }
      } else if (msg.type === 'chat') {
        // broadcast and persist
        const payload = { id: uuidv4(), roomId: ws.roomId, from: ws.displayName, text: msg.text, ts: new Date().toISOString() };
        broadcastToRoom(ws.roomId, { type:'chat', message: payload }, ws);
        // persist
        const all = read(DB.messages);
        all.push(payload);
        write(DB.messages, all);
      } else if (msg.type === 'leave') {
        if (ws.roomId && rooms.has(ws.roomId)) {
          const set = rooms.get(ws.roomId);
          set.delete(ws);
          broadcastToRoom(ws.roomId, { type:'peer-leave', id: ws.id }, ws);
          if (set.size === 0) rooms.delete(ws.roomId);
          ws.roomId = null;
        }
      }
    } catch (e) {
      console.error('WS message error', e);
    }
  });

  ws.on('close', ()=>{
    if (ws.roomId && rooms.has(ws.roomId)) {
      const set = rooms.get(ws.roomId);
      set.delete(ws);
      broadcastToRoom(ws.roomId, { type:'peer-leave', id: ws.id }, ws);
      if (set.size === 0) rooms.delete(ws.roomId);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, ()=> console.log(`Server running on http://localhost:${PORT}`));
