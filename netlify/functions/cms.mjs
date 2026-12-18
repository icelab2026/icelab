import { getStore } from '@netlify/blobs';
import { scrypt, randomBytes, createHash, createCipheriv, createDecipheriv } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const origin = 'https://icelab2026.github.io';
const repository = 'https://api.github.com/repos/icelab2026/icelab';
const content = repository + '/contents/content/site.json';
const headers = {
  'Cache-Control':'no-store',
  'Access-Control-Allow-Origin':origin,
  'Access-Control-Allow-Headers':'Content-Type, Authorization',
  'Access-Control-Allow-Methods':'POST, OPTIONS',
  'Vary':'Origin'
};
const reply = (data, status=200) => Response.json(data,{status,headers});
const fail = (error,status=400) => reply({error},status);
const random = () => randomBytes(32).toString('base64url');
const hash = value => createHash('sha256').update(value).digest();
const sessionKey = value => 'sessions/' + hash(value).toString('hex');

function seal(value,key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm',key,iv);
  const encrypted = Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
  return {iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:encrypted.toString('base64')};
}

function unseal(record,key) {
  const cipher = createDecipheriv('aes-256-gcm',key,Buffer.from(record.iv,'base64'));
  cipher.setAuthTag(Buffer.from(record.tag,'base64'));
  return cipher.update(record.data,'base64','utf8') + cipher.final('utf8');
}

function github(url,token,body) {
  return fetch(url,{
    method:body?'PUT':'GET',
    redirect:'error',
    headers:{Authorization:'Bearer '+token,'User-Agent':'icelab-admin','Content-Type':'application/json'},
    body:body?JSON.stringify(body):undefined,
    signal:AbortSignal.timeout(25000)
  });
}

async function authenticate(store,input) {
  const {action,username,password}=input;
  if(typeof username!=='string'||!username.trim()||username.length>64||
     typeof password!=='string'||!password||password.length>256)return fail('请填写账号和密码。');
  let account=await store.get('admin',{type:'json'});
  let token;
  if(action==='setup'){
    if(account)return fail('管理员已设置，请直接登录。',409);
    if(password.length<12)return fail('请设置至少 12 位密码。');
    token=input.ownerToken;
    if(typeof token!=='string'||!token.startsWith('github_pat_')||token.length>300||/\s/.test(token))
      return fail('请使用实验室账号的细粒度令牌。');
    const user=await github('https://api.github.com/user',token);
    if(!user.ok||(await user.json()).login?.toLowerCase()!=='icelab2026')
      return fail('请使用实验室账号 icelab2026 验证身份。',403);
    const repo=await github(repository,token);
    if(!repo.ok||!(await repo.json()).permissions?.admin)return fail('需要实验室仓库管理员权限。',403);
    const salt=random();
    const key=await derive(password,salt,32,{N:131072,r:8,p:1,maxmem:256*1024*1024});
    account={username:username.trim(),salt,secret:seal(token,key)};
    const result=await store.setJSON('admin',account,{onlyIfNew:true});
    if(!result.modified)return fail('管理员已设置，请直接登录。',409);
  }else{
    if(!account)return fail('请先完成首次设置。',409);
    const key=await derive(password,account.salt,32,{N:131072,r:8,p:1,maxmem:256*1024*1024});
    try{token=unseal(account.secret,key);}catch{return fail('账号或密码错误。',401);}
    if(username.trim()!==account.username)return fail('账号或密码错误。',401);
  }
  const session=random();
  const secret=seal(token,hash('unlock:'+session));
  await store.setJSON(sessionKey(session),{secret,expires:Date.now()+8*3600000});
  return reply({session});
}

export default async function handler(request) {
  if(request.headers.get('origin')!==origin)return fail('请求来源无效。',403);
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(request.method!=='POST'||!request.headers.get('content-type')?.startsWith('application/json'))return fail('请求格式无效。');
  try{
    const input=await request.json();
    const store=getStore({name:'icelab-admin',consistency:'strong'});
    if(input.action==='login'||input.action==='setup')return await authenticate(store,input);
    const session=request.headers.get('authorization')?.match(/^Bearer ([\w-]{43})$/)?.[1];
    if(!session)return fail('请重新登录。',401);
    const id=sessionKey(session);
    if(input.action==='logout'){await store.delete(id);return reply({ok:true});}
    const saved=await store.get(id,{type:'json'});
    if(!saved||saved.expires<=Date.now()){
      if(saved)await store.delete(id);
      return fail('登录已过期，请保存草稿后重新登录。',401);
    }
    if(input.action!=='publish'||!Array.isArray(input.rows)||!input.rows.length||
       !input.rows.every(row=>row&&typeof row.id==='string'&&typeof row.title==='string'&&Number.isInteger(row.section))||
       !/^[0-9a-f]{40}$/.test(input.sha))return fail('稿件或版本无效。');
    const token=unseal(saved.secret,hash('unlock:'+session));
    const bytes=Buffer.from(JSON.stringify(input.rows,null,2)+'\n');
    if(bytes.length>8*1024*1024)return fail('内容超过 8 MiB，请缩小图片。',413);
    const result=await github(content,token,{message:'更新实验室网站内容',branch:'main',sha:input.sha,content:bytes.toString('base64')});
    if(result.status===409||result.status===422)return fail('内容版本已变化，请核对最新稿件。',409);
    if(!result.ok)return fail('发布失败，请检查实验室的 GitHub 令牌有效期及 Contents 写入权限。',result.status);
    return reply({sha:(await result.json()).content.sha});
  }catch{return fail('后台服务暂时不可用，请稍后再试。',503);}
}

export const config={path:"/api/cms",rateLimit:{action:'rate_limit',aggregateBy:['ip'],windowLimit:20,windowSize:60}};
