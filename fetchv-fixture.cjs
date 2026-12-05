const http = require('node:http');
const fs = require('node:fs');
const [file] = process.argv.slice(2);
const size = fs.statSync(file).size;
http.createServer((req,res) => {
  if (req.url !== '/sample.mp4') {
    res.setHeader('Content-Type', 'text/html');
    res.end('<title>FetchV Local Test</title><video controls muted preload="auto" src="/sample.mp4"></video>');
    return;
  }
  const match = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
  const start = match ? Number(match[1]) : 0;
  const end = match && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  res.writeHead(match ? 206 : 200, {
    'Content-Type': 'video/mp4', 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes',
    ...(match ? { 'Content-Range': 'bytes ' + start + '-' + end + '/' + size } : {}),
  });
  fs.createReadStream(file, { start, end }).pipe(res);
}).listen(38419, '127.0.0.1');
