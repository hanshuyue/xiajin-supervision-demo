import { createServer } from 'node:http'
import { BlockList } from 'node:net'
import { networkInterfaces } from 'node:os'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'

const host = process.argv[2]
const nic = Object.values(networkInterfaces()).flat().find(n => n.address === host && !n.internal)
if (!nic?.cidr || nic.family !== 'IPv4') throw Error('Missing LAN address')
const clients = new BlockList()
clients.addSubnet(host, Number(nic.cidr.split('/')[1]))
const root = new URL('../dist-lan/', import.meta.url)
const types = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css', '.svg':'image/svg+xml', '.png':'image/png', '.webp':'image/webp',
  '.jpg':'image/jpeg', '.woff2':'font/woff2', '.json':'application/json' }
createServer(async (req, res) => {
  res.setHeader('Cache-Control','no-cache')
  if (!clients.check(req.socket.remoteAddress) || req.headers.host !== host + ':5191') {
    return res.writeHead(403).end()
  }
  if (!['GET','HEAD'].includes(req.method)) return res.writeHead(405).end()
  const path = req.url.split('?')[0]
  const file = path === '/' ? 'index.html' : path.slice(1)
  if (!/^(index\.html|favicon\.svg|assets\/[a-zA-Z0-9_.-]+)$/.test(file)) return res.writeHead(404).end()
  try {
    const data = await readFile(new URL(file,root))
    res.writeHead(200, {'Content-Type':types[extname(file)] || 'application/octet-stream','Content-Length':data.length})
    res.end(data)
  } catch { res.writeHead(404).end() }
}).listen(5191,host,()=>console.log('http://' + host + ':5191/'))
