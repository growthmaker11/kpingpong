/**
 * K탁구클럽 Google Sheets 예약 API
 * 기존 스프레드시트 두 탭: "무료체험", "정기레슨"
 * 배포: 웹 앱 > 실행 사용자: 나 / 액세스: 모든 사용자
 * 예약자 개인정보 조회/변경 API는 제공하지 않습니다.
 */
const KTT_SHEET_ID = '18TYhmmcdCPprarOCsDGq78Ll8NLO0XYBjnLLbIVAKi4';
const KTT_TZ = 'Asia/Seoul';
const KTT_HEADERS = ['접수번호','접수일시','레슨일자','시작시간','종료시간','이름','연락처','탁구실력','레슨경험','예약상태','개인정보동의','규정동의','최종수정','관리자메모','레슨유형'];
const KTT_LEVELS = ['완전초보','초보','입문','중급','상급'];
function kttNow(){return new Date();}
function kttText(value, max){return String(value == null ? '' : value).trim().slice(0,max);}
function kttSafeCell(value){
  const s=String(value == null ? '' : value);
  return /^[\s]*[=+\-@\t\r]/.test(s) ? "'" + s : s;
}
function kttDate(value){return /^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(Date.parse(value+'T12:00:00Z'));}
function kttSchedule(kind, day){
  if(!kttDate(day))return [];
  const dow=new Date(day+'T12:00:00Z').getUTCDay();
  const ranges=kind==='trial'?([1,2,4,5].includes(dow)?[[10,12],[14,16],[19,22]]:[]):kind==='regular'?([2,4].includes(dow)?[[19,22]]:([0,6].includes(dow)?[[15,19]]:[])):[];
  return ranges.reduce((a,r)=>{for(let m=r[0]*60;m<r[1]*60;m+=30)a.push(('0'+Math.floor(m/60)).slice(-2)+':'+(m%60===0?'00':'30'));return a;},[]);
}
function kttToday(){return Utilities.formatDate(kttNow(), KTT_TZ, 'yyyy-MM-dd');}
function kttSlotOpen(day,slot){
  const now=Utilities.formatDate(kttNow(),KTT_TZ,'yyyy-MM-dd HH:mm');
  const end=new Date(day+'T12:00:00Z');const max=new Date(kttToday()+'T12:00:00Z');max.setUTCDate(max.getUTCDate()+60);
  return end>=new Date(kttToday()+'T12:00:00Z') && end<=max && (day+' '+slot)>now;
}
function kttSheets(){const ss=SpreadsheetApp.openById(KTT_SHEET_ID);return {trial:ss.getSheetByName('무료체험'),regular:ss.getSheetByName('정기레슨')};}
function kttRows(sheet){
  if(!sheet)throw new Error('예약 시트 탭을 찾을 수 없습니다.');
  const last=sheet.getLastRow();return last>1?sheet.getRange(2,1,last-1,KTT_HEADERS.length).getDisplayValues():[];
}
function kttActive(row){return !['취소','cancelled'].includes(String(row[9]||'').trim());}
function kttTaken(sheets,day){
  const taken=new Set();
  [sheets.trial,sheets.regular].forEach(sheet=>kttRows(sheet).forEach(r=>{if(r[2]===day&&kttActive(r))taken.add(r[3]);}));
  return taken;
}
function kttResponse(payload,nonce){
  const clean=JSON.stringify({kttNonce:nonce,payload}).replace(/</g,'\\u003c');
  const html='<!doctype html><meta charset="utf-8"><script>window.parent.postMessage('+clean+',"*");</script><p>예약 접수 결과를 전달했습니다. 이 창을 닫아도 됩니다.</p>';
  return HtmlService.createHtmlOutput(html).setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}
function doGet(e){
  const p=(e&&e.parameter)||{};const cb=kttText(p.callback,90);
  if(!/^ktt_cb_[A-Za-z0-9_]+$/.test(cb))return ContentService.createTextOutput('Invalid callback');
  let payload;
  try{
    if(p.action!=='availability')throw new Error('지원되지 않는 조회입니다.');
    const kind=kttText(p.kind,10),day=kttText(p.day,10);
    const slots=kttSchedule(kind,day);
    const taken=kttTaken(kttSheets(),day);
    payload={ok:true,slots:slots.map(slot=>({slot,available:kttSlotOpen(day,slot)&&!taken.has(slot)}))};
  }catch(err){payload={ok:false,message:String(err.message||err)};}
  return ContentService.createTextOutput(cb+'('+JSON.stringify(payload)+');').setMimeType(ContentService.MimeType.JAVASCRIPT);
}
function doPost(e){
  const p=(e&&e.parameter)||{};const nonce=kttText(p.nonce,120);
  if(!/^ktt_\d+_[a-z0-9]+$/.test(nonce))return kttResponse({ok:false,message:'요청 확인값 오류'},nonce);
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(15000))return kttResponse({ok:false,message:'예약 요청이 몰리고 있습니다. 잠시 후 다시 시도해 주세요.'},nonce);
  try{
    if(p.action!=='book')throw new Error('지원되지 않는 요청입니다.');
    const kind=kttText(p.kind,10),day=kttText(p.day,10),slot=kttText(p.slot,5);
    const name=kttText(p.name,40),phone=kttText(p.phone,20).replace(/\D/g,'');
    const level=kttText(p.level,20),experience=kttText(p.experience,1000);
    if(!['trial','regular'].includes(kind))throw new Error('잘못된 예약 유형입니다.');
    if(!kttSchedule(kind,day).includes(slot)||!kttSlotOpen(day,slot))throw new Error('선택한 레슨 날짜·시간을 예약할 수 없습니다.');
    if(name.length<2||name.length>40||!/^(010)\d{8}$/.test(phone))throw new Error('이름과 휴대전화 번호를 확인해 주세요.');
    if(!KTT_LEVELS.includes(level))throw new Error('탁구 실력을 선택해 주세요.');
    if(String(p.privacy)!=='true'||String(p.policy)!=='true')throw new Error('필수 동의가 필요합니다.');
    const sheets=kttSheets();
    if(kttTaken(sheets,day).has(slot))throw new Error('이미 신청된 시간입니다. 다른 시간을 선택해 주세요.');
    if(kind==='trial'&&kttRows(sheets.trial).some(r=>r[6].replace(/\D/g,'')===phone&&kttActive(r)))throw new Error('무료 체험은 최초 1회만 신청할 수 있습니다.');
    const sheet=sheets[kind];const now=kttNow();const dateTime=Utilities.formatDate(now,KTT_TZ,'yyyy-MM-dd HH:mm:ss');
    const end=slot.slice(0,2)+':'+slot.slice(3);const m=Number(slot.slice(0,2))*60+Number(slot.slice(3))+30;
    const endTime=('0'+Math.floor(m/60)).slice(-2)+':'+(m%60===0?'00':'30');
    const id='K'+Utilities.formatDate(now,KTT_TZ,'yyMMddHHmmss')+Utilities.getUuid().slice(0,5).toUpperCase();
    const row=[id,dateTime,day,slot,endTime,name,"'"+phone,level,experience,'예약확인대기','동의','동의',dateTime,'',kind==='trial'?'무료체험':'정기레슨'];
    sheet.appendRow(row.map(kttSafeCell));
    return kttResponse({ok:true,booking_no:id,message:'접수되었습니다.'},nonce);
  }catch(err){return kttResponse({ok:false,message:String(err.message||err)},nonce);}
  finally{lock.releaseLock();}
}
