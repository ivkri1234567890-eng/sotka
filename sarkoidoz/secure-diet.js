/* Саркоидоз: локальный зашифрованный дневник и общий рацион.
   Никаких внешних запросов, пользовательских данных или готовых паролей. */
'use strict';
(function(){
  const E=new TextEncoder(),D=new TextDecoder('utf-8',{fatal:true});
  const ITER=600000,MAX_FILE=15*1024*1024,MAX_PACKAGE=100*1024*1024;
  const TYPES={'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png','image/webp':'webp'};
  const rand=n=>crypto.getRandomValues(new Uint8Array(n));
  function b64(x){x=new Uint8Array(x);let s='';for(let i=0;i<x.length;i+=32768)s+=String.fromCharCode(...x.subarray(i,i+32768));return btoa(s)}
  function deb64(s,max=MAX_PACKAGE){if(typeof s!=='string'||s.length>Math.ceil(max/3)*4+4||s.length%4||!/^[A-Za-z0-9+/]*={0,2}$/.test(s))throw Error('Некорректный base64 или слишком большой файл');const a=atob(s);if(a.length>max)throw Error('Слишком большой файл');return Uint8Array.from(a,c=>c.charCodeAt(0))}
  function hex(a){return [...new Uint8Array(a)].map(b=>b.toString(16).padStart(2,'0')).join('')}
  async function digest(x){return hex(await crypto.subtle.digest('SHA-256',x))}
  function supported(){return Boolean(window.isSecureContext&&window.crypto&&crypto.subtle&&window.indexedDB)}
  function goodPhrase(s){return typeof s==='string'&&s.length>=14&&s.length<=512&&/\p{L}/u.test(s)&&new Set(s.toLowerCase().replace(/\s/g,'')).size>=6}
  async function keyFor(phrase,salt,iterations=ITER){if(typeof phrase!=='string'||!phrase.length||phrase.length>512||iterations!==ITER||salt.length<16||salt.length>64)throw Error('Некорректные параметры ключа');const raw=await crypto.subtle.importKey('raw',E.encode(phrase),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations,hash:'SHA-256'},raw,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
  async function pinDigest(pin,salt){return digest(E.encode('local-ui-pin-v2|'+salt+'|'+pin))}
  async function seal(key,id,v){const iv=rand(12);const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:E.encode(id)},key,E.encode(JSON.stringify(v)));return {id,ivBase64:b64(iv),ciphertextBase64:b64(ct)}}
  async function unseal(key,row){if(!row||typeof row.id!=='string')throw Error('Файл хранилища повреждён');const iv=deb64(row.ivBase64,12);if(iv.length!==12)throw Error('Некорректный IV');const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:E.encode(row.id)},key,deb64(row.ciphertextBase64,MAX_PACKAGE));return JSON.parse(D.decode(plain))}
  class SecureStore{
    constructor(){this.conn=null;this.key=null;this.config=null;this.writes=Promise.resolve()}
    async open(){if(!supported())throw Error('Необходим современный браузер и HTTPS');if(this.conn)return this.conn;this.conn=await new Promise((ok,no)=>{const r=indexedDB.open('sarko-encrypted-v2',1);r.onupgradeneeded=()=>r.result.createObjectStore('records',{keyPath:'id'});r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});return this.conn}
    async read(id){const db=await this.open();return new Promise((ok,no)=>{const r=db.transaction('records').objectStore('records').get(id);r.onsuccess=()=>ok(r.result||null);r.onerror=()=>no(r.error)})}
    async all(){const db=await this.open();return new Promise((ok,no)=>{const r=db.transaction('records').objectStore('records').getAll();r.onsuccess=()=>ok(r.result||[]);r.onerror=()=>no(r.error)})}
    async rawBatch(rows,remove=[],clear=false){const db=await this.open();return new Promise((ok,no)=>{const t=db.transaction('records','readwrite'),s=t.objectStore('records');if(clear)s.clear();for(const id of remove)s.delete(id);for(const r of rows)s.put(r);t.oncomplete=ok;t.onerror=()=>no(t.error||Error('Не удалось сохранить'));t.onabort=()=>no(t.error||Error('Сохранение отменено'))})}
    meta(){return this.read('config')}
    async setup(pin,phrase,state,files){if(await this.meta())throw Error('Хранилище уже создано');if(!/^\d{4}$/.test(pin))throw Error('Введите четыре цифры для локального PIN');if(!goodPhrase(phrase))throw Error('Фраза — минимум 14 символов, с буквами; не используйте PIN');const salt=rand(16),pinSalt=b64(rand(16));const k=await keyFor(phrase,salt);const meta={id:'config',format:'sarko-vault',version:2,kdf:'PBKDF2-SHA256',iterations:ITER,saltBase64:b64(salt),pinSalt,pinDigest:await pinDigest(pin,pinSalt)};let rows=[meta,await seal(k,'state',state)];for(const f of files)rows.push(await seal(k,'f:'+f.id,f));await this.rawBatch(rows);this.config=meta;this.key=k;return state}
    async unlock(pin,phrase){const m=await this.meta();if(!m||m.format!=='sarko-vault'||m.version!==2)throw Error('Хранилище не найдено');if(await pinDigest(pin,m.pinSalt)!==m.pinDigest)throw Error('Неверный локальный PIN');const k=await keyFor(phrase,deb64(m.saltBase64,64),m.iterations);let value;try{value=await unseal(k,await this.read('state'))}catch{throw Error('Неверная секретная фраза или повреждённые данные')};this.config=m;this.key=k;return value}
    write(entries,remove=[]){if(!this.key)return Promise.reject(Error('Сначала разблокируйте хранилище'));const k=this.key,snap=entries.map(([id,v])=>[id,JSON.parse(JSON.stringify(v))]);const work=this.writes.catch(()=>{}).then(async()=>{let rows=[];for(const [id,v] of snap)rows.push(await seal(k,id,v));await this.rawBatch(rows,remove)});this.writes=work;return work}
    saveState(db){return this.write([['state',db]])}
    putFile(f){return this.write([['f:'+f.id,f]])}
    async getFile(id){if(!this.key)throw Error('Сначала разблокируйте хранилище');const row=await this.read('f:'+id);return row?unseal(this.key,row):null}
    delFile(id){return this.write([],['f:'+id])}
    async importFiles(db,files){return this.write([['state',db],...files.map(f=>['f:'+f.id,f])])}
    async lock(){await this.writes.catch(()=>{});this.key=null;this.config=null}
    async backup(){if(!this.key)throw Error('Хранилище заблокировано');await this.writes;const rows=await this.all();return {app:'sarko-encrypted',v:2,config:rows.find(x=>x.id==='config'),records:rows.filter(x=>x.id!=='config')}}
    async replace(state,files){if(!this.key)throw Error('Хранилище заблокировано');await this.writes;const rows=[this.config,await seal(this.key,'state',state)];for(const f of files)rows.push(await seal(this.key,'f:'+f.id,f));await this.rawBatch(rows,[],true)}
  }
  function dateOK(s){if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const d=new Date(s+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s}
  function safeName(n){if(typeof n!=='string'||!n.trim()||n.length>250||/[\u0000-\u001f\u007f<>/\\]/.test(n))throw Error('Некорректное имя файла');return n}
  function signature(b){const starts=a=>a.every((n,i)=>b[i]===n);if(starts([37,80,68,70,45]))return 'application/pdf';if(starts([255,216,255]))return 'image/jpeg';if(starts([137,80,78,71,13,10,26,10]))return 'image/png';if(starts([82,73,70,70])&&[87,69,66,80].every((n,i)=>b[8+i]===n))return 'image/webp';return ''}
  async function normalizedFile(name,mimeType,bytes,date='',label=''){name=safeName(name);if(bytes.length===0||bytes.length>MAX_FILE)throw Error('Пустой файл или размер более 15 МБ: '+name);const actual=signature(bytes);if(!TYPES[actual]||(mimeType&&mimeType!=='application/octet-stream'&&mimeType!==actual))throw Error('Тип файла не соответствует содержимому: '+name+' (PDF, JPEG, PNG или WebP)');if(date&&!dateOK(date))throw Error('Дата должна быть в виде ГГГГ-ММ-ДД: '+name);if(typeof label!=='string'||label.length>250)throw Error('Некорректная подпись');return {name,mime:actual,data:'data:'+actual+';base64,'+b64(bytes),hash:await digest(bytes),date:date||'',label:label||''}}
  async function fromFiles(files){if(!files.length||files.length>100)throw Error('Выберите от 1 до 100 файлов');let total=0,out=[];for(const f of files){total+=f.size;if(f.size>MAX_FILE||total>MAX_PACKAGE)throw Error('Слишком большой файл или комплект');out.push(await normalizedFile(f.name,f.type,new Uint8Array(await f.arrayBuffer())))}return out}
  async function decryptPackage(o,phrase){if(!o||o.version!==1||o.format!=='sarkoidoz-encrypted-import'||o.kdf!=='PBKDF2-SHA256'||o.iterations!==ITER)throw Error('Неизвестный формат защищённого пакета');const salt=deb64(o.saltBase64,64),iv=deb64(o.ivBase64,12);if(iv.length!==12)throw Error('Некорректный IV пакета');try{const k=await keyFor(phrase,salt,o.iterations);const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv},k,deb64(o.ciphertextBase64,MAX_PACKAGE));return JSON.parse(D.decode(plain))}catch{throw Error('Неверный пароль пакета или пакет повреждён')}}
  async function fromManifest(o){if(!o||o.version!==1||(!Array.isArray(o.files)&&o.files!==undefined)||((o.files||[]).length===0&&(!Array.isArray(o.observations)||!o.observations.length))||(o.files||[]).length>100)throw Error('В пакете не найден список документов или результатов версии 1');let out=[],total=0;for(const f of o.files||[]){if(!f||typeof f!=='object')throw Error('Некорректная запись документа');const bytes=deb64(f.dataBase64,MAX_FILE);total+=bytes.length;if(total>MAX_PACKAGE)throw Error('Комплект больше 100 МБ');out.push(await normalizedFile(f.name,f.mimeType,bytes,f.date||'',f.label||''))}return out}
  function observationText(v,max,label,required=false){if(v==null&& !required)return '';if(typeof v!=='string'||v.length>max||/[\u0000-\u001f\u007f]/.test(v)||required&&!v.trim())throw Error('Некорректное поле результата: '+label);return v.trim().normalize('NFC')}
  async function observationsFromManifest(o){if(!o||o.version!==1)throw Error('Некорректный пакет результатов');if(o.observations===undefined)return [];if(!Array.isArray(o.observations)||o.observations.length>1000)throw Error('Недопустимый список результатов (до 1000)');const rows=[];for(const x of o.observations){if(!x||typeof x!=='object'||Array.isArray(x)||typeof x.value!=='number'||!Number.isFinite(x.value))throw Error('Числовой результат отсутствует');const date=x.date||'';if(date&&!dateOK(date))throw Error('Некорректная дата результата');const name=observationText(x.name,250,'название',true),unit=observationText(x.unit,80,'единицы'),method=observationText(x.method,300,'метод'),source=observationText(x.source,400,'источник'),sourceFileName=x.sourceFileName?safeName(x.sourceFileName):'',referenceText=observationText(x.referenceText,500,'референс'),markerKey=observationText(x.markerKey,80,'ключ');const refs={};for(const k of ['refLow','refHigh']){if(x[k]==null)continue;if(typeof x[k]!=='number'||!Number.isFinite(x[k]))throw Error('Некорректный числовой референс');refs[k]=x[k]}if(refs.refLow!=null&&refs.refHigh!=null&&refs.refLow>refs.refHigh)throw Error('Неверный диапазон референса');rows.push({date,name,unit,value:x.value,method,source,sourceFileName,referenceText,markerKey,...refs})}return rows}
  async function stableKey(parts){return digest(E.encode(JSON.stringify(parts)))}
  async function decodeBackup(o,phrase){if(!o||o.app!=='sarko-encrypted'||o.v!==2||!o.config||!Array.isArray(o.records)||o.records.length>1000)throw Error('Неизвестный формат копии');const m=o.config;if(m.id!=='config'||m.format!=='sarko-vault'||m.version!==2||m.kdf!=='PBKDF2-SHA256'||m.iterations!==ITER)throw Error('Некорректные параметры копии');const k=await keyFor(phrase,deb64(m.saltBase64,64),m.iterations);let state=null,files=[];try{for(const r of o.records){const v=await unseal(k,r);if(r.id==='state')state=v;else if(r.id.startsWith('f:')&&r.id==='f:'+v.id)files.push(v);else throw Error('Некорректный объект')}}catch{throw Error('Неверная фраза резервной копии либо повреждение')};if(!state)throw Error('Нет данных дневника');return{state,files}}
  const breakfasts=[
    'Овсяная каша с яблоком; натуральный йогурт без сахара*',
    'Омлет с цветной капустой; тост и огурец',
    'Рисовая каша с грушей; варёное яйцо',
    'Пшённая каша с тыквой; яблоко',
    'Тост с яйцом и огурцом; груша',
    'Натуральный йогурт без сахара* с грушей; овсяная каша',
    'Рисовая каша с яблоком; омлет с кабачком',
    'Запечённое яблоко; омлет и тост',
    'Каша из пшена с грушей; яйцо',
    'Овсяная каша с грушей; тост с огурцом'];
  const lunches=[
    'Овощной суп с рисом; отварная курица; салат из огурца',
    'Суп из цветной капусты; макароны с тушёными кабачками',
    'Рис с индейкой; салат из капусты и огурца',
    'Тыквенный суп; тост; запечённая рыба',
    'Капустный суп без копчёностей; рис и яйцо',
    'Куриный суп с вермишелью и кабачками; яблоко',
    'Тушёная капуста с морковью; макароны и индейка',
    'Крем-суп из кабачка; рис и отварное яйцо',
    'Суп с овощами и макаронами; салат из огурцов',
    'Рис с овощами на оливковом масле; нежирная рыба'];
  const dinners=[
    'Запечённая рыба с кабачком; рис',
    'Макароны с цветной капустой и яйцом',
    'Тушёные кабачки и тыква; рис',
    'Овощное рагу с индейкой; салат из огурцов',
    'Рис с запечённой рыбой и цветной капустой',
    'Омлет с кабачком и капустой; тост',
    'Запечённая курица; макароны с цветной капустой',
    'Тыквенно-кабачковое рагу; рис и варёное яйцо',
    'Нежирная рыба на пару; овощи и макароны',
    'Капуста с рисом и яйцом; огурец'];
  window.SKSecure={SecureStore,goodPhrase,fromFiles,fromManifest,observationsFromManifest,stableKey,decryptPackage,decodeBackup,b64,deb64,dateOK,signature,normalizedFile,MAX_PACKAGE,MAX_FILE,diet:{breakfasts,lunches,dinners}};
})();
