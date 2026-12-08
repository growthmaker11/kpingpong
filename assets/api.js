/* K탁구클럽 예약 API: Google Apps Script (Supabase 미사용) */
(() => {
  'use strict';
  const cfg=window.KTT_CONFIG||{};
  const url=String(cfg.appsScriptUrl||'').trim();
  const ready=/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec(?:\?.*)?$/.test(url);
  const levelNames=['완전초보','초보','입문','중급','상급'];
  function seoulToday(){const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const x=t=>p.find(q=>q.type===t).value;return `${x('year')}-${x('month')}-${x('day')}`;}
  function addDays(day,n){const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
  function schedules(kind,day){const w=new Date(day+'T12:00:00Z').getUTCDay();const ranges=kind==='trial'?([1,2,4,5].includes(w)?[[10,12],[14,16],[19,22]]:[]):([2,4].includes(w)?[[19,22]]:[0,6].includes(w)?[[15,19]]:[]);return ranges.flatMap(([start,end])=>Array.from({length:(end-start)*2},(_,i)=>String(start+Math.floor(i/2)).padStart(2,'0')+':'+(i%2?'30':'00')));}
  function previewSlots(kind,day){if(day<seoulToday()||day>addDays(seoulToday(),60))return [];return schedules(kind,day).map(slot=>({slot,available:true}));}
  function jsonp(params,timeout=12000){
    if(!ready)return Promise.reject(new Error('Google Apps Script 배포 주소가 아직 설정되지 않았습니다.'));
    return new Promise((resolve,reject)=>{
      const callback='ktt_cb_'+Date.now()+'_'+Math.floor(Math.random()*1e7);
      const script=document.createElement('script');let settled=false;
      const cleanup=()=>{delete window[callback];script.remove();clearTimeout(timer);};
      const finish=(err,result)=>{if(settled)return;settled=true;cleanup();err?reject(err):resolve(result);};
      const timer=setTimeout(()=>finish(new Error('시간 조회에 실패했습니다. 다시 시도해 주세요.')),timeout);
      window[callback]=result=>finish(null,result);
      script.onerror=()=>finish(new Error('시간 조회 서비스에 접속하지 못했습니다.'));
      const q=new URLSearchParams({...params,callback});script.src=url+(url.includes('?')?'&':'?')+q;document.head.appendChild(script);
    });
  }
  async function availableSlots(kind,day){
    if(!ready)return previewSlots(kind,day);
    const res=await jsonp({action:'availability',kind,day});
    if(!res.ok)throw new Error(res.message||'예약 시간 조회 실패');
    const allowed=new Set(schedules(kind,day));
    return (res.slots||[]).filter(x=>allowed.has(x.slot)).map(x=>({slot:x.slot,available:Boolean(x.available)}));
  }
  function booking(data){
    if(!ready)return Promise.reject(new Error('예약 접수 연결 전입니다.'));
    // 개인정보는 URL/JSONP로 보내지 않고 POST 폼의 본문으로만 전송합니다.
    return new Promise((resolve,reject)=>{
      const nonce='ktt_'+Date.now()+'_'+Math.random().toString(36).slice(2);
      const frame=document.createElement('iframe');frame.name=nonce;frame.style.display='none';frame.title='예약 신청 응답';
      const form=document.createElement('form');form.method='POST';form.action=url;form.target=nonce;form.style.display='none';
      const fields={...data,nonce,action:'book'};
      for(const [key,value] of Object.entries(fields)){const input=document.createElement('input');input.type='hidden';input.name=key;input.value=String(value);form.appendChild(input);}
      let finished=false;
      const cleanup=()=>{window.removeEventListener('message',onMessage);clearTimeout(timer);setTimeout(()=>{form.remove();frame.remove();},100);};
      const done=(err,val)=>{if(finished)return;finished=true;cleanup();err?reject(err):resolve(val);};
      function onMessage(e){if(e.source!==frame.contentWindow||!e.data||e.data.kttNonce!==nonce)return;
        const v=e.data.payload||{};done(v.ok?null:new Error(v.message||'예약 신청이 거절되었습니다.'),v);
      }
      const timer=setTimeout(()=>done(new Error('접수 응답을 확인하지 못했습니다. 중복 신청하기 전에 010-6357-8180으로 접수 여부를 확인해 주세요.')),25000);
      window.addEventListener('message',onMessage);document.body.append(frame,form);form.submit();
    });
  }
  window.KTT={ready,seoulToday,addDays,schedules,previewSlots,availableSlots,booking,levelNames};
})();
