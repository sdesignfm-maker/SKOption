'use strict';
const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createWriteStream } = require('node:fs');
const { pipeline } = require('node:stream/promises');
const { Transform } = require('node:stream');

const LIMIT = 2 * 1024 ** 3;
const problem = (status,message) => Object.assign(Error(message),{status});

// The directory is private. A successful database update, never a file overwrite,
// switches the current asset. All FFmpeg output paths are server-generated.
async function encrypt(source, dir, binary = process.env.FFMPEG_PATH || 'ffmpeg') {
  const asset = randomBytes(16).toString('hex');
  const folder = path.join(dir,'video',asset);
  await fs.mkdir(folder,{recursive:true,mode:0o700});
  const input = path.join(folder,'source.mp4');
  const info = path.join(folder,'keyinfo');
  try {
    let bytes = 0;
    const limit = new Transform({ transform(chunk, _, done) {
      bytes += chunk.length;
      if (bytes > LIMIT) return done(problem(413,'Upload an MP4 under 2 GiB.'));
      done(null,chunk);
    }});
    await pipeline(source, limit, createWriteStream(input,{flags:'wx',mode:0o600}));
    const key = path.join(folder,'secret');
    await fs.writeFile(key, randomBytes(16), {mode:0o600});
    await fs.writeFile(info,'key\nsecret\n',{mode:0o600});
    await new Promise((resolve,reject) => {
      const proc = spawn(binary,[
        '-nostdin','-v','error','-protocol_whitelist','file','-f','mov','-i','source.mp4',
        '-map','0:v:0','-map','0:a:0?','-map_metadata','-1',
        '-c:v','libx264','-preset','veryfast','-threads','2','-pix_fmt','yuv420p',
        '-vf','scale=-2:trunc(min(720\\,ih)/2)*2','-crf','23','-force_key_frames','expr:gte(t,n_forced*6)',
        '-c:a','aac','-b:a','128k','-hls_time','6','-hls_playlist_type','vod',
        '-hls_key_info_file','keyinfo','-hls_segment_filename','seg%05d.ts','index.m3u8'
      ],{cwd:folder, windowsHide:true, stdio:'ignore', timeout:3*3600*1000});
      proc.once('error',()=>reject(problem(503,'FFmpeg is unavailable. Check the server setup.')));
      proc.once('close',code=>code===0 ? resolve() : reject(problem(422,'Could not process this MP4. Check the video and FFmpeg.')));
    });
    const list = await fs.readFile(path.join(folder,'index.m3u8'),'utf8');
    if (!list.includes('METHOD=AES-128') || !list.includes('#EXT-X-ENDLIST') || !/^seg\d+\.ts\r?$/m.test(list)) {
      throw problem(422,'Unable to create an encrypted playlist.');
    }
    await Promise.all([fs.unlink(input),fs.unlink(info)]);
    const duration = [...list.matchAll(/#EXTINF:([\d.]+)/g)].reduce((a,m)=> a+Number(m[1]),0);
    return { asset, minutes:Math.max(1, Math.round(duration / 60)) };
  } catch(err) {
    await fs.rm(folder,{recursive:true,force:true});
    throw err;
  }
}
module.exports = { encrypt,LIMIT };
