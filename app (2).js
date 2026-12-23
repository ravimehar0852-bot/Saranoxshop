import {configured,watchUser,signUp,logIn,logOut,resetPassword,createShop,saveShop,saveProduct,removeProduct,saveBill,watchData} from './firebase.js';

const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rs=n=>'₹'+(Math.round(n*100)/100).toLocaleString('en-IN');
const day=d=>d.getFullYear()+'-'+(d.getMonth()+1)+'-'+d.getDate();
const ls={get(k,d){try{return JSON.parse(localStorage.getItem('srx_'+k))??d}catch{return d}},set(k,v){try{localStorage.setItem('srx_'+k,JSON.stringify(v))}catch{}}};
let shop={},products={},bills=[],cart=[],uid=null,ready=false,unsub=[],todayBills=[],todayKey=day(new Date()),editing=null,timer;

function toast(t){const m=$('msg');m.textContent=t;m.hidden=false;clearTimeout(timer);timer=setTimeout(()=>m.hidden=true,2600)}
const key=c=>String(c).replace(/[^A-Za-z0-9-]/g,'_').slice(0,80);

const failed=e=>{console.error(e);toast('Could not save to the server.')};

/* bill */
function beep(){try{const a=beep.a;const o=a.createOscillator();o.connect(a.destination);o.frequency.value=1200;o.start();o.stop(a.currentTime+.09)}catch{}navigator.vibrate?.(60)}
function unlockSound(){try{beep.a=beep.a||new AudioContext();beep.a.resume()}catch{}}
function add(p){
  if(document.activeElement?.closest('#cart'))document.activeElement.blur();
  const l=cart.find(x=>x.code===p.code);
  l?l.qty++:cart.push({code:p.code,name:p.name,price:p.price,qty:1,isNew:!!p.isNew});
  beep();toast(p.isNew?'New item added. Enter its rate in the bill.':p.name+' added');draw();
}
function scanned(code){
  code=String(code).trim();if(!code||document.querySelector('dialog[open]'))return;
  if(products[code])return add(products[code]);
  if(cart.some(l=>l.code===code))return add({code});
  const name='Item '+code;
  add({code,name,price:0,isNew:true});
  lookupName(code).then(found=>{
    const l=cart.find(x=>x.code===code);
    if(found&&l&&l.name===name){l.name=found;remember(l);draw()}
  });
}
/* a new barcode is saved once it has a rate, so the next scan is automatic */
function remember(l){
  if(!l.isNew||!(l.price>0))return;
  const p={code:l.code,name:l.name.trim()||'Item '+l.code,price:l.price,stock:null};
  products[l.code]=p;saveProduct(uid,key(l.code),p).catch(failed);
}
const sum=()=>cart.reduce((s,l)=>s+l.price*l.qty,0);
const payable=()=>$('final').value===''?sum():+$('final').value;
function totals(){$('total').textContent=rs(payable());$('final').placeholder=rs(sum())}
function draw(){
  if(uid)ls.set('cart_'+uid,cart);
  if(!document.activeElement?.matches('#cart input'))$('cart').innerHTML=cart.length?cart.map((l,i)=>`<div class="item line${l.price>0?'':' need'}"><input class="name" data-i="${i}" data-f="name" value="${esc(l.name)}" aria-label="item name" maxlength="80"><div class="row">₹<input class="rate" type="number" min="0" step="0.01" inputmode="decimal" data-i="${i}" data-f="price" value="${l.price||''}" placeholder="Rate" aria-label="rate"><div class="g mut" id="amt${i}">= ${rs(l.price*l.qty)}</div><button data-q="${i}" data-d="-1" aria-label="decrease">−</button><b>${l.qty}</b><button data-q="${i}" data-d="1" aria-label="increase">+</button></div></div>`).join(''):'<p class="mut">The bill is empty. Scan an item.</p>';
  totals();
  $('quick').innerHTML=Object.values(products).filter(p=>p.quick).sort((a,b)=>a.name.localeCompare(b.name)).map(p=>`<button data-quick="${esc(p.code)}">${p.photo?.startsWith('data:image/')?`<img src="${esc(p.photo)}" alt="">`:`<div class="ph">${esc(p.name[0])}</div>`}<div>${esc(p.name)}</div><b>${rs(p.price)}${p.loose?'/kg':''}</b></button>`).join('');
  const q=$('search').value.toLowerCase();
  const list=Object.values(products).filter(p=>(p.name+' '+p.code).toLowerCase().includes(q)).sort((a,b)=>a.name.localeCompare(b.name));
  $('items').innerHTML=list.length?list.map(p=>`<div class="row item"><div class="g">${esc(p.name)}<div class="mut">${p.quick?(p.loose?'Tap item · per kg':'Tap item'):esc(p.code)}${p.stock!=null?' · stock '+p.stock:''}</div></div><b>${rs(p.price)}</b><button data-e="${esc(p.code)}">Edit</button></div>`).join(''):'<p class="mut">No items yet. Items are saved here the first time you scan them.</p>';
  $('today').textContent=rs(todayBills.reduce((s,b)=>s+b.total,0));
  $('todayN').textContent=todayBills.length+' bill';
  $('hist').innerHTML=bills.length?bills.slice(0,100).map((b,i)=>`<div class="row item"><div class="g">Bill ${esc(b.no)}<div class="mut">${esc(new Date(b.ts).toLocaleString('en-IN'))}</div></div><b>${rs(b.total)}</b><button data-b="${i}">View</button></div>`).join(''):'<p class="mut">No bills yet.</p>';
  $('shopName').textContent=shop.name||'';
  $('shopId').textContent=shop.id?'ID: '+shop.id:'';
}
function openEdit(code,fromScan){
  const p=products[code],loose=code==null;editing={code,fromScan,loose};
  $('editTitle').textContent=loose?'Loose item':p?'Edit item':'New item (fill in only once)';
  $('editCode').textContent=loose?'':'Barcode: '+code;
  $('eName').value=p?.name||'';$('ePrice').value=p?.price??'';$('eStock').value=p?.stock??'';
  $('del').hidden=!p;$('stockBox').hidden=loose;$('edit').showModal();
}
/* try the free Open Food Facts database for the name (it has no shop price) */
async function lookupName(code){
  if(!/^\d{8,14}$/.test(code))return '';
  try{
    const r=await fetch('https://world.openfoodfacts.org/api/v2/product/'+code+'.json?fields=product_name,brands,quantity',{signal:AbortSignal.timeout(6000)});
    const x=(await r.json()).product;
    return x?.product_name?[x.brands?.split(',')[0],x.product_name,x.quantity].filter(Boolean).join(' ').slice(0,80):'';
  }catch{return ''}
}
$('editForm').onsubmit=async e=>{
  e.preventDefault();const {code,fromScan,loose}=editing;
  const name=$('eName').value.trim(),price=+$('ePrice').value;if(!name)return;
  $('edit').close();
  if(loose)return add({code:'L'+Date.now(),name,price});
  const st=$('eStock').value;
  const p={...products[code],code,name,price,stock:st===''?null:+st};
  products[code]=p;saveProduct(uid,key(code),p).catch(failed);
  fromScan?add(p):draw();
};
$('del').onclick=async()=>{const c=editing.code;if($('del').textContent==='Delete'){$('del').textContent='Confirm delete?';return}delete products[c];$('edit').close();removeProduct(uid,key(c)).catch(failed);draw()};
$('edit').addEventListener('close',()=>$('del').textContent='Delete');
$('cancel').onclick=()=>$('edit').close();

function billString(b){
  return [shop.name||'Saranox',shop.addr,shop.phone&&'Mob: '+shop.phone,shop.id&&'Shop ID: '+shop.id,'Bill: '+b.no,new Date(b.ts).toLocaleString('en-IN'),'----------------',
  ...b.lines.map(l=>`${l.name}\n  ${l.qty} x ${rs(l.price)} = ${rs(l.qty*l.price)}`),'----------------',b.adjust&&(b.adjust<0?'Discount: ':'Extra: ')+rs(Math.abs(b.adjust)),'TOTAL: '+rs(b.total),shop.upi&&'UPI: '+shop.upi,'Thank you!'].filter(Boolean).join('\n');
}
function showBill(b){const t=billString(b);$('billText').textContent=t;$('wa').href='https://wa.me/?text='+encodeURIComponent(t);$('close').textContent='Close';$('billBox').showModal()}
$('done').onclick=()=>{
  if(!cart.length)return toast('Scan an item first');
  if(cart.some(l=>!(l.price>0)))return toast('Enter the rate for the highlighted items');
  const now=new Date(),b={no:now.getTime().toString(36).toUpperCase().slice(-6),ts:now.getTime(),lines:cart.map(({code,name,price,qty})=>({code,name,price,qty})),total:Math.round(payable()*100)/100};
  const adjust=Math.round((b.total-sum())*100)/100;if(adjust)b.adjust=adjust;
  if(day(now)!==todayKey)watch();
  const stock=b.lines.filter(l=>products[l.code]?.stock!=null).map(l=>({id:key(l.code),qty:l.qty}));
  /* not awaited: offline, the write is queued and sent later */
  saveBill(uid,b.ts+'-'+b.no,b,stock).catch(failed);
  cart=[];$('final').value='';draw();showBill(b);
};
$('copy').onclick=()=>navigator.clipboard.writeText($('billText').textContent).then(()=>toast('Copied'),()=>toast('Could not copy'));
$('close').onclick=()=>$('billBox').close();
let armed=0;
$('clear').onclick=()=>{if(Date.now()-armed>3000){armed=Date.now();return toast('Tap again to clear the bill')}cart=[];$('final').value='';draw()};
document.addEventListener('click',e=>{
  const t=e.target.closest('button');if(!t)return;
  if(t.dataset.quick)tapItem(t.dataset.quick);
  if(t.dataset.q){const i=+t.dataset.q;cart[i].qty+=+t.dataset.d;if(cart[i].qty<1)cart.splice(i,1);draw()}
  if(t.dataset.e!==undefined)openEdit(t.dataset.e,false);
  if(t.dataset.b)showBill(bills[+t.dataset.b]);
});
$('manual').onsubmit=e=>{
  e.preventDefault();unlockSound();
  const name=$('mName').value.trim(),price=+$('mPrice').value;if(!name)return;
  e.target.reset();add({code:'L'+Date.now(),name,price});
};
/* name and rate are editable inside the bill */
$('cart').addEventListener('input',e=>{
  const i=+e.target.dataset.i,l=cart[i];if(!l)return;
  l[e.target.dataset.f]=e.target.dataset.f==='price'?Math.max(0,+e.target.value||0):e.target.value;
  e.target.closest('.line').classList.toggle('need',!(l.price>0));
  $('amt'+i).textContent='= '+rs(l.price*l.qty);ls.set('cart_'+uid,cart);totals();
});
$('cart').addEventListener('change',e=>{const l=cart[+e.target.dataset.i];if(l)remember(l)});
$('final').oninput=totals;
/* price list upload */
$('csv').onchange=async e=>{
  const f=e.target.files[0];e.target.value='';if(!f)return;
  let n=0;
  for(const row of (await f.text()).split(/\r?\n/)){
    const cells=(row.match(/("([^"]|"")*"|[^,;]*)([,;]|$)/g)||[]).map(x=>x.replace(/[,;]$/,'').replace(/^"|"$/g,'').replace(/""/g,'"').trim());
    const [code,name,price]=cells;
    if(!code||!name||!(+price>0)||/e\+/i.test(code))continue;
    const p={code,name:name.slice(0,80),price:+price,stock:products[code]?.stock??null};
    products[code]=p;saveProduct(uid,key(code),p).catch(failed);n++;
  }
  toast(n?n+' items saved':'No valid rows. Use: barcode, name, price');draw();
};
$('codeForm').onsubmit=e=>{e.preventDefault();unlockSound();const v=$('code').value;$('code').value='';scanned(v)};
$('search').oninput=draw;

/* scanner gun: types the number like a keyboard, then Enter */
let buf='',last=0;
document.addEventListener('keydown',e=>{
  if(!ready)return;
  if(e.target.matches('input,textarea')||document.querySelector('dialog[open]'))return;
  if(Date.now()-last>100)buf='';last=Date.now();
  if(e.key==='Enter'&&buf.length>3){e.preventDefault();scanned(buf);buf=''}else if(e.key.length===1)buf+=e.key;
});

/* tap items: photo + rate, no barcode needed */
let picked=null;
function tapItem(code){
  const p=products[code];if(!p)return;unlockSound();
  if(!p.loose)return add(p);
  picked=p;$('aTitle').textContent=p.name+' · '+rs(p.price)+'/kg';$('aCustom').value='';$('amountBox').showModal();
}
function addAmount(amount){
  if(!(amount>0))return;
  const g=amount/picked.price*1000,weight=g>=1000?+(g/1000).toFixed(2)+' kg':Math.round(g)+' g';
  $('amountBox').close();
  add({code:picked.code+'@'+amount,name:picked.name+' ('+weight+')',price:amount});
}
$('amounts').onclick=e=>{const b=e.target.closest('button');if(b)addAmount(+b.dataset.amt)};
$('amountForm').onsubmit=e=>{e.preventDefault();addAmount(+$('aCustom').value)};
$('aCancel').onclick=()=>$('amountBox').close();
$('newQuick').onclick=()=>{$('quickForm').reset();$('quickBox').showModal()};
$('qCancel').onclick=()=>$('quickBox').close();
/* photo is shrunk to a small square so it fits inside the item record */
async function thumb(file){
  const img=await createImageBitmap(file),side=Math.min(img.width,img.height),cv=document.createElement('canvas');
  cv.width=cv.height=200;cv.getContext('2d').drawImage(img,(img.width-side)/2,(img.height-side)/2,side,side,0,0,200,200);
  return cv.toDataURL('image/jpeg',0.7);
}
$('quickForm').onsubmit=async e=>{
  e.preventDefault();
  const name=$('qName').value.trim(),price=+$('qPrice').value,file=$('qPhoto').files[0];if(!name)return;
  const p={code:'Q'+Date.now(),name,price,stock:null,quick:true,loose:$('qLoose').checked};
  if(file)try{p.photo=await thumb(file)}catch{toast('Photo could not be read. Item saved without it.')}
  $('quickBox').close();products[p.code]=p;saveProduct(uid,p.code,p).catch(failed);draw();
};

/* camera: an item held in view is added only once */
let stream=null,reader=null,loop=null,seen={code:'',t:0};
function hit(code){const now=Date.now(),same=code===seen.code&&now-seen.t<1500;seen={code,t:now};if(!same)scanned(code)}
function camFail(t){stop();$('camNote').textContent=t;$('camNote').hidden=false}
function stop(){clearTimeout(loop);loop=null;reader?.reset();reader=null;stream?.getTracks().forEach(t=>t.stop());stream=null;$('video').hidden=true;$('cam').textContent='📷 Start scanning'}
$('cam').onclick=async()=>{
  unlockSound();if(stream)return stop();
  $('camNote').hidden=true;$('cam').disabled=true;
  try{
    stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment',width:{ideal:1280}}});
    const v=$('video');v.hidden=false;$('cam').textContent='⏹ Stop camera';
    let det=null;
    if('BarcodeDetector' in window){const f=(await BarcodeDetector.getSupportedFormats()).filter(x=>['ean_13','ean_8','upc_a','upc_e','code_128','code_39','itf','qr_code'].includes(x));if(f.includes('ean_13'))det=new BarcodeDetector({formats:f})}
    if(det){v.srcObject=stream;await v.play();
      const tick=async()=>{if(!stream)return;try{const r=await det.detect(v);if(r[0])hit(r[0].rawValue)}catch{}if(stream)loop=setTimeout(tick,200)};tick();
    }else if(window.ZXing){reader=new ZXing.BrowserMultiFormatReader();await reader.decodeFromStream(stream,v,r=>{if(r)hit(r.getText())})}
    else camFail('Scanner did not load. Check the internet, or type the number.');
  }catch(e){camFail('Camera is not available. Open the site in Chrome or Safari and allow camera access. You can also use "From photo" or type the barcode.')}
  $('cam').disabled=false;
};
$('photo').onchange=async e=>{
  const f=e.target.files[0];e.target.value='';if(!f)return;unlockSound();
  if(!window.ZXing)return toast('Scanner did not load. Check the internet.');
  const url=URL.createObjectURL(f);
  try{const r=await new ZXing.BrowserMultiFormatReader().decodeFromImageUrl(url);scanned(r.getText())}
  catch{toast('Could not read the barcode. Take a closer, straight, clear photo.')}
  URL.revokeObjectURL(url);
};

/* tabs, shop ID */
const tabs=[['bill','Bill'],['items','Items'],['hist','History'],['shop','Shop']];
function go(t){
  if(t!=='bill')stop();
  tabs.forEach(([k])=>{$('t-'+k).hidden=k!==t});
  [...$('nav').children].forEach(b=>b.className=b.dataset.t===t?'p':'');
}
$('shopForm').onsubmit=async e=>{
  e.preventDefault();
  const data={name:$('sName').value.trim(),owner:$('sOwner').value.trim(),phone:$('sPhone').value.trim(),addr:$('sAddr').value.trim(),upi:$('sUpi').value.trim()};
  if(shop.id){saveShop(uid,{...data,id:shop.id}).catch(failed);toast('Shop saved');go('bill');return}
  const btn=e.submitter;btn.disabled=true;
  try{const id=await createShop(uid,data);shop={...data,id};draw();toast('Shop created. ID: '+id);go('bill')}
  catch(err){console.error(err);toast('Could not create the shop. Check internet and Firestore rules.')}
  btn.disabled=false;
};
function fillForm(){for(const [i,k] of [['sName','name'],['sOwner','owner'],['sPhone','phone'],['sAddr','addr'],['sUpi','upi']])$(i).value=shop[k]||''}
function hideSplash(){const s=$('splash');if(!s)return;setTimeout(()=>{s.style.opacity=0;setTimeout(()=>s.remove(),400)},700)}
function watch(){
  unsub.forEach(f=>f());todayKey=day(new Date());
  const start=new Date().setHours(0,0,0,0);
  unsub=watchData(uid,start,{
    shop(v){
      shop=v||{};
      if(!ready){ready=true;$('load').hidden=true;$('nav').hidden=false;fillForm();go(shop.id?'bill':'shop')}
      else if(!$('shopForm').contains(document.activeElement))fillForm();
      draw();
    },
    products(list){products={};list.forEach(p=>products[p.code]=p);draw()},
    bills(list){bills=list;draw()},
    today(list){todayBills=list;draw()},
    error(e){console.error(e);$('load').hidden=false;$('load').textContent='Could not load data. Check your internet and Firestore rules, then reload.'}
  });
}

$('nav').innerHTML=tabs.map(([k,n])=>`<button data-t="${k}">${n}</button>`).join('');
$('nav').onclick=e=>{const b=e.target.closest('button');if(b)go(b.dataset.t)};
$('logout').onclick=()=>logOut();

/* login */
const why=e=>({'auth/invalid-credential':'Wrong email or password.','auth/email-already-in-use':'This email already has an account. Log in.','auth/invalid-email':'Enter a valid email.','auth/weak-password':'Password needs at least 6 characters.','auth/network-request-failed':'No internet connection.','auth/too-many-requests':'Too many attempts. Try later.'}[e.code]||'Something went wrong ('+e.code+')');
const creds=()=>[$('email').value.trim(),$('pass').value];
$('authForm').onsubmit=e=>{e.preventDefault();logIn(...creds()).catch(x=>toast(why(x)))};
$('signup').onclick=()=>{if($('authForm').reportValidity())signUp(...creds()).catch(x=>toast(why(x)))};
$('forgot').onclick=()=>{if($('email').reportValidity())resetPassword($('email').value.trim()).then(()=>toast('If this email has an account, a reset link has been sent.'),x=>toast(why(x)))};

if(!configured){$('load').textContent='Firebase is not set up yet. Fill in firebase-config.js (see README.md).';hideSplash()}
else watchUser(user=>{
  unsub.forEach(f=>f());unsub=[];stop();$('edit').close();$('billBox').close();$('quickBox').close();$('amountBox').close();
  shop={};products={};bills=[];todayBills=[];cart=[];ready=false;uid=user?.uid||null;
  ['bill','items','hist','shop'].forEach(t=>$('t-'+t).hidden=true);
  $('nav').hidden=true;$('auth').hidden=!!user;$('load').hidden=!user;$('load').textContent='Loading…';
  $('authForm').reset();$('final').value='';$('shopForm').reset();
  if(user){cart=ls.get('cart_'+uid,[]);watch()}
  draw();hideSplash();
});

/* offline support */
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(e=>console.error(e));
const netState=()=>$('net').hidden=navigator.onLine;
addEventListener('online',netState);addEventListener('offline',netState);netState();
