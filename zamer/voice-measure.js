/* 3.8.9-web-20261222.10 */
/* One-shot, opt-in measurement dictation. Never saves or advances a survey. */
(function(root){
  'use strict';
  const word = new Map(Object.entries({
    ноль:0,один:1,одна:1,два:2,две:2,три:3,четыре:4,пять:5,шесть:6,семь:7,восемь:8,девять:9,
    десять:10,одиннадцать:11,двенадцать:12,тринадцать:13,четырнадцать:14,пятнадцать:15,шестнадцать:16,семнадцать:17,восемнадцать:18,девятнадцать:19,
    двадцать:20,тридцать:30,сорок:40,пятьдесят:50,шестьдесят:60,семьдесят:70,восемьдесят:80,девяносто:90,
    сто:100,двести:200,триста:300,четыреста:400,пятьсот:500,шестьсот:600,семьсот:700,восемьсот:800,девятьсот:900
  }));
  function thousandPart(s){
    if(/^\d{1,5}$/.test(s)) return Number(s);
    if(!s)return null;
    let sum=0,last=4;
    for(const t of s.split(' ')){
      const n=word.get(t);
      const slot=n>=100?3:n>=20?2:1;
      if(n==null || slot>=last || (n>=10&&n<20&&last<3) || (!n&&s!=='ноль'))return null;
      sum+=n;last=slot;
    }
    return sum;
  }
  function number(s){
    if(/^\d+(?:[,.]\d+)?$/.test(s))return Number(s.replace(',','.'));
    if(/^\d{1,2}(?: \d{3})+$/.test(s))return Number(s.replace(/ /g,''));
    const thousands=s.match(/^(.*?) ?тысяч(?:а|и|у)?(?: (.+))?$/u);
    if(thousands){
      const a=thousands[1]?thousandPart(thousands[1]):1,b=thousands[2]?thousandPart(thousands[2]):0;
      return a!=null&&a>0&&b!=null&&b<1000?a*1000+b:null;
    }
    return thousandPart(s);
  }
  function parse(text){
    const s=String(text??'').toLowerCase().replace(/ё/g,'е').replace(/[.!?]+$/,'').replace(/[,;]\s+(?=[а-я])/g,' ').replace(/\s+/g,' ').trim();
    if(!s)return null;
    const groups=s.match(/^(.+?) ?(миллиметр(?:а|ов)?|мм|сантиметр(?:а|ов)?|см|метр(?:а|ов)?|м)(?: (?:и )?(.+?) ?(миллиметр(?:а|ов)?|мм|сантиметр(?:а|ов)?|см))?$/u);
    function factor(u){return /^(?:мм|милли)/.test(u)?1:/^(?:см|санти)/.test(u)?10:1000;}
    let v;
    if(groups){
      const a=number(groups[1]),m=factor(groups[2]);
      if(a==null)return null;
      v=a*m;
      if(groups[3]){
        const b=number(groups[3]),n=factor(groups[4]);
        if(b==null || b*n>=m || n>=m || !Number.isInteger(a))return null;
        v+=b*n;
      }
    }else{
      v=number(s);
      // A decimal without a unit is unsafe; integer dictation uses millimetres.
      if(v==null||!Number.isInteger(v))return null;
    }
    return Number.isFinite(v)&&v>=1&&v<=100000?Math.round(v*1000)/1000:null;
  }
  if(typeof module!=='undefined'&&module.exports){module.exports={parse};return;}
  if(!root.document)return;
  const doc=root.document;
  let active;
  function show(button,message,accept){
    const container=button.parentElement;
    if(!container?.isConnected)return;
    container.parentElement?.querySelector(':scope > .zvoice-status')?.remove();
    const box=doc.createElement('div');box.className='zvoice-status small';box.setAttribute('role','status');
    box.textContent=message;
    if(accept){
      for(const [label,action] of [['Вставить',accept],['Отмена',()=>{}]]){
        const b=doc.createElement('button');b.type='button';b.className='btn sec';b.textContent=label;
        b.addEventListener('click',()=>{box.remove();action();});box.appendChild(b);
      }
    }
    container.after(box);
  }
  doc.addEventListener('click',event=>{
    const button=event.target.closest?.('[data-zvoice]');
    if(!button)return;
    const field=doc.getElementById(button.dataset.zvoice);
    if(!field||field.disabled||field.readOnly)return;
    if(active){try{active.abort();}catch{} active=null;}
    const Speech=root.SpeechRecognition||root.webkitSpeechRecognition;
    if(!Speech||root.isSecureContext===false){
      show(button,'Голосовой ввод недоступен. Введите размер вручную или используйте диктовку на клавиатуре.');return;
    }
    if(!root.confirm('Разрешить распознавание одного замера? Браузер может обработать речь через интернет. Размер сохранится только по вашей команде.'))return;
    let sr;
    try{sr=new Speech();}catch{show(button,'Не удалось запустить микрофон.');return;}
    active=sr;sr.lang='ru-RU';sr.continuous=false;sr.interimResults=false;sr.maxAlternatives=1;
    let finished=false;
    const oldValue=field.value;
    sr.onresult=e=>{
      if(active!==sr || !field.isConnected || !button.isConnected)return;
      finished=true;
      const transcript=e.results?.[0]?.[0]?.transcript;
      const mm=parse(transcript);
      if(mm==null){show(button,'Размер не распознан однозначно. Скажите, например: «два метра девятьсот миллиметров».');return;}
      show(button,'Распознано: '+mm.toLocaleString('ru-RU')+' мм. ',()=>{
        if(!field.isConnected||field.value!==oldValue)return;
        const metres=field.dataset.voiceUnit==='m'||/(?:,\s*м|\(м\))\s*$/.test(field.placeholder||'');
        field.value=String(metres?mm/1000:mm);
        field.dispatchEvent(new Event('input',{bubbles:true}));
        field.focus();
      });
    };
    sr.onerror=()=>{if(active!==sr)return;finished=true;show(button,'Микрофон недоступен или распознавание не сработало. Можно ввести размер вручную.');};
    sr.onend=()=>{if(active!==sr)return;active=null;if(!finished)show(button,'Речь не распознана. Попробуйте ещё раз или введите размер вручную.');};
    show(button,'Слушаю один замер… Например: «два метра девятьсот миллиметров».');
    try{sr.start();}catch{active=null;show(button,'Не удалось запустить микрофон.');}
    setTimeout(()=>{if(active===sr){try{sr.stop();}catch{} if(!button.isConnected)active=null;}},9000);
  });
})(typeof window==='undefined'?globalThis:window);
