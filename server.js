const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const fs = require('fs');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const MESSAGES_FILE = path.join(__dirname, 'messages.json');
const MAX_HISTORY = 50;

// 从文件加载消息
function loadMessages() {
  try {
    const data = fs.readFileSync(MESSAGES_FILE, 'utf-8');
    return JSON.parse(data);
  } catch {
    return [];
  }
}

// 保存消息到文件
function saveMessages(messages) {
  fs.writeFileSync(MESSAGES_FILE, JSON.stringify(messages, null, 2), 'utf-8');
}

// 添加一条消息并持久化
function addMessage(msg) {
  const messages = loadMessages();
  msg.id = Date.now() + '_' + Math.random().toString(36).substring(2, 11);
  messages.push(msg);
  saveMessages(messages);
  return msg;
}

// 获取最近 N 条消息
function getRecentMessages(n) {
  const messages = loadMessages();
  return messages.slice(-n);
}

// 获取所有消息（导出用）
function getAllMessages() {
  return loadMessages();
}

// 在线用户: ws -> { nickname }
const clients = new Map();

// 静态文件服务
app.use(express.static(path.join(__dirname, 'public')));

// 导出聊天记录 API
app.get('/api/export', (req, res) => {
  const messages = getAllMessages();
  let txt = '=== 聊天室聊天记录 ===\n\n';
  messages.forEach(msg => {
    const time = new Date(msg.time).toLocaleString('zh-CN');
    if (msg.type === 'system') {
      txt += `[${time}] ${msg.text}\n`;
    } else {
      txt += `[${time}] ${msg.nickname}：${msg.text}\n`;
    }
  });
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="chat_history.txt"');
  res.send(txt);
});

wss.on('connection', (ws) => {
  let nickname = '';

  ws.on('message', (data) => {
    try {
      const parsed = JSON.parse(data);

      if (parsed.type === 'join') {
        nickname = parsed.nickname;
        clients.set(ws, { nickname });

        // 发送最近 50 条历史消息给新用户
        const recentMsgs = getRecentMessages(MAX_HISTORY);
        ws.send(JSON.stringify({ type: 'history', messages: recentMsgs }));

        // 广播加入通知
        const joinMsg = addMessage({
          type: 'system',
          text: `${nickname} 加入了聊天室`,
          time: new Date().toISOString()
        });
        broadcast({ type: 'message', message: joinMsg });
        broadcast({ type: 'online', count: clients.size });

      } else if (parsed.type === 'message') {
        const msg = addMessage({
          type: 'chat',
          nickname: nickname,
          text: parsed.text,
          time: new Date().toISOString()
        });
        broadcast({ type: 'message', message: msg });
      }
    } catch (e) {
      console.error('处理消息出错:', e.message);
    }
  });

  ws.on('close', () => {
    if (nickname) {
      clients.delete(ws);
      const leaveMsg = addMessage({
        type: 'system',
        text: `${nickname} 离开了聊天室`,
        time: new Date().toISOString()
      });
      broadcast({ type: 'message', message: leaveMsg });
      broadcast({ type: 'online', count: clients.size });
    } else {
      clients.delete(ws);
    }
  });

  ws.on('error', () => {
    clients.delete(ws);
  });
});

function broadcast(data) {
  const msg = JSON.stringify(data);
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
  });
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`聊天室已启动 → http://localhost:${PORT}`);
});
