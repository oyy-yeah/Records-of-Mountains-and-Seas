import { readdir, mkdir } from "node:fs/promises";
import { join, extname, basename } from "node:path";
const ROOT = import.meta.dir, UP = join(ROOT,"uploads"), OUT = join(ROOT,"output");
await mkdir(UP,{recursive:true}); await mkdir(OUT,{recursive:true});
type Media={id:string,name:string,type:string,time:number,tags:string[]};
let media:Media[]=[]; let storyboard:any[]=[];
const json=(o:any,s=200)=>new Response(JSON.stringify(o),{status:s,headers:{"content-type":"application/json"}});
async function thumb(m:Media){
  const out=join(OUT,m.id+".jpg");
  const args=m.type==="video"
    ?["ffmpeg","-y","-ss","1","-i",join(UP,m.name),"-frames:v","1","-vf","scale=480:-1",out]
    :["ffmpeg","-y","-i",join(UP,m.name),"-vf","scale=480:-1",out];
  await Bun.spawn(args,{stdout:"ignore",stderr:"ignore"}).exited;
}
function tagByName(name:string){const t:string[]=[];
  for(const [k,v] of Object.entries({海:"海湾",山:"山地",营:"营地",日出:"日出",日落:"日落",夜:"夜景",人:"人物",吃:"美食",城:"城市",桥:"桥梁"}))
    if(name.includes(k))t.push(v);
  return t.length?t:["旅途"];}
Bun.serve({port:3210,async fetch(req){
  const u=new URL(req.url);
  if(u.pathname==="/")return new Response(Bun.file(join(ROOT,"public/index.html")));
  if(u.pathname.startsWith("/uploads/"))return new Response(Bun.file(join(UP,basename(u.pathname))));
  if(u.pathname.startsWith("/output/"))return new Response(Bun.file(join(OUT,basename(u.pathname))));
  if(u.pathname==="/api/media"&&req.method==="GET")return json(media);
  if(u.pathname==="/api/upload"&&req.method==="POST"){
    const fd=await req.formData(); const added:Media[]=[];
    for(const f of fd.getAll("files") as File[]){
      const name=Date.now()+"_"+f.name.replace(/[^\w.\u4e00-\u9fa5-]/g,"_");
      await Bun.write(join(UP,name),f);
      const m:Media={id:crypto.randomUUID().slice(0,8),name,
        type:/\.(mp4|mov|webm)$/i.test(name)?"video":"image",
        time:f.lastModified||Date.now(),tags:tagByName(f.name)};
      media.push(m); added.push(m); await thumb(m);
    }
    media.sort((a,b)=>a.time-b.time); return json(added);
  }
  if(u.pathname==="/api/align"&&req.method==="POST"){
    const {narration}=await req.json();
    const sentences=String(narration).split(/[。！？\n]+/).map(s=>s.trim()).filter(Boolean);
    storyboard=sentences.map((s,i)=>{
      const scored=media.map(m=>({m,score:m.tags.reduce((a,t)=>a+(s.includes(t)?1:0),0)}))
        .sort((a,b)=>b.score-a.score);
      const pick=scored[0]?.score>0?scored[0].m:media[i%Math.max(media.length,1)];
      return {sentence:s,mediaId:pick?.id??null,candidates:scored.slice(0,3).map(x=>({id:x.m.id,score:x.score}))};
    });
    return json(storyboard);
  }
  if(u.pathname==="/api/render"&&req.method==="POST"){
    if(!storyboard.length)return json({error:"先生成分镜"},400);
    const parts:string[]=[];
    for(let i=0;i<storyboard.length;i++){
      const m=media.find(x=>x.id===storyboard[i].mediaId); if(!m)continue;
      const part=join(OUT,`part${i}.mp4`), sub=storyboard[i].sentence.replace(/[':]/g," ");
      const vf=`scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,drawtext=text='${sub}':fontsize=36:fontcolor=white:borderw=2:x=(w-text_w)/2:y=h-80`;
      const args=m.type==="video"
        ?["ffmpeg","-y","-t","4","-i",join(UP,m.name),"-vf",vf,"-an","-r","30",part]
        :["ffmpeg","-y","-loop","1","-t","3","-i",join(UP,m.name),"-vf",vf,"-r","30",part];
      await Bun.spawn(args,{stdout:"ignore",stderr:"ignore"}).exited; parts.push(part);
    }
    const list=join(OUT,"list.txt");
    await Bun.write(list,parts.map(p=>`file '${p}'`).join("\n"));
    const film=join(OUT,"film.mp4");
    await Bun.spawn(["ffmpeg","-y","-f","concat","-safe","0","-i",list,"-c","copy",film],{stdout:"ignore",stderr:"ignore"}).exited;
    return json({film:"/output/film.mp4"});
  }
  return json({error:"not found"},404);
}});
console.log("山海记 http://localhost:3210");
