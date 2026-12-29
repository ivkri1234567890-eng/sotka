import {randomBytes,createCipheriv} from 'node:crypto';
export function fixture(revision=101,count=2){
 const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 return {revision,updated:new Date().toISOString(),state:{projects:[{id:'p',name:'Синтетический проект',mode:'Развитие',goal:'Проверка',due:'2099-12-31',metrics:[]}],tasks:Array.from({length:count},(_,i)=>({id:'t'+i,project:'p',title:'Тестовая задача '+(i+1),area:'Проверка',phase:'Тест',owner:'ИИ',start:day,due:'2099-12-31',repeat:'daily',status:'planned',expected:'Исходный результат '+i,history:{[day]:{status:'planned',evidence:'Синтетическое примечание для проверки статусов и сохранения данных. '.repeat(5),actualDate:''}}})),findings:[],journal:[]}}
}
export function legacyFixture(data,key){const nonce=randomBytes(12),c=createCipheriv('aes-256-gcm',key,nonce);c.setAAD(Buffer.from('gandiva-snapshot-v1:'+data.revision));const cipher=Buffer.concat([c.update(Buffer.from(JSON.stringify(data),'utf8')),c.final(),c.getAuthTag()]);return {v:1,revision:data.revision,nonce:nonce.toString('base64url'),cipher:cipher.toString('base64url')}}
export function tamper(box){const bytes=Buffer.from(box.cipher,'base64url');bytes[0]^=1;return {...box,cipher:bytes.toString('base64url')}}
