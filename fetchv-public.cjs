require('node:http').createServer((req,res)=>{
 res.setHeader('Content-Type','text/html');
 res.end('<title>FetchV Public Test</title><video controls muted loop src="https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4"></video>');
}).listen(38420,'127.0.0.1');
