/* ───────── Названия: правила, мат в любой записи, похожие написания ───────── */
const NAME=(()=>{
const CY={а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'e',ж:'J',з:'z',и:'i',й:'i',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'h',ц:'Z',ч:'C',ш:'S',щ:'S',ъ:'',ы:'i',ь:'',э:'E',ю:'u',я:'A',і:'i',ї:'i',є:'e',ў:'o',қ:'k',ғ:'g',ҳ:'h'};
const LOOK={a:'а',b:'в',c:'с',e:'е',h:'н',k:'к',m:'м',o:'о',p:'р',t:'т',x:'х',y:'у'},LOOK2={...LOOK,b:'б',n:'п',u:'и',r:'г'};
const DIG=[{},{0:'o',1:'i',3:'z',4:'C',5:'s',6:'b',7:'t',8:'v',9:'g','@':'a',$:'s'},{0:'o',1:'i',3:'e',4:'a',5:'s',6:'b',7:'t',8:'b',9:'я','@':'a',$:'s'}];
const lat=(s,j,c,x)=>(j==='j'?s.replace(/j/g,'J'):s).replace(/shch|sch/g,'S').replace(/sh/g,'S').replace(/ch/g,'C').replace(/zh/g,'J').replace(/kh/g,'h').replace(/ts|tz/g,'Z').replace(/ck/g,'k').replace(/ph/g,'f').replace(/oo/g,'u').replace(/ee/g,'i').replace(/(ya|ja|ia)/g,'A').replace(/(ye|je|yo|jo|io)/g,'e').replace(/(yu|ju)/g,'u').replace(/y/g,'i').replace(/j/g,j).replace(/J/g,'j').replace(/c/g,c).replace(/x/g,x).replace(/w/g,'v').replace(/q/g,'k').replace(/Z/g,'c');
const cyr=s=>s.replace(/[а-яёіїєўқғҳ]/g,c=>CY[c]??c),dbl=s=>s.replace(/(.)\1+/g,'$1');
/* корни в общей записи: C=ч, S=ш/щ, j=ж, A=я, E=э */
const OKW=/strahu[ieA]|psihu[ieA]|duhu[ieA]|[cC]ihuA?hu?A?|komand|mandarin|pastuhu|petuhu/g;
const BAD=[/hu[iA](?!t)|hue(?!l|n)|hu[iA]t|huil|ohuen|ohuel|nahu[ieA]|ahue/,/pi[zs]d[aeiuAonr]|pi[zs]d$|pezduk/,/^(za|na|vi|ot|u|pod|raz|raj|do|pro|po|o|iz|pere|pri|s|v|ob|ti|mne)?eb(a|e[tlnd]|i|u|l|n|A|o|$|t)/,/(dolb|dalb)[oaA]i?eb/,/[aeiou]eban|eblan|eblo|ebuC|uebi|uebok/,/^(za|na|v|po|o|s|bli)?blA(t|d|$|m|n|h|s)/,/^bla(t|d)?$|^blad(i|sk|in)|^bliat|^blea[td]|suka?blA?/,/^(ti|ah|vi|nu|vot|A)?suk(a|i|u|e|oi|ami|in|ina|ini|)$|^suka[^CSl]|^suC(k|ar|ii$|ina$)/,/pid[oa]r|pidr|pedik|pederas|petuSar/,/mudak|mudil|mudoz|mudaC|mudo[zh]/,/g[ao]ndon/,/zalup/,/droC(i|u|e|k|il|$)/,/Sluh|Sluk?h|Salav|^kurv[aiu]/,/^(v|na|po)?jop(a|u|i|e|ka|nik|$)/,/govn|^derm[oa]$|^dermo/,/^(na|za|o?bo|pere|u)?sr(at$|ati|atA|an[iA]$|al[aAi]?$|u$|un)/,/^trah(a[tlnie]|n|$)/,/^(porn|seks|penis|vagin|minet|sperm|dildo|sisk|siski|orgazm|erotik)|pornuh|masturb|onanis|prostitut|putana/,/^mand[au]$|^mandavo/,/^elda(k|$)/,/^p[ie]rd(e|i|a|u)|^Cmo(Si|$)/,/gitler|hitler|svastik|zighail|ziggail|^faSist|^naci(st|k|$)|^nazi/,/^Curk|^jid(i|o|$|ov)|^nig(er|a|r)[aiu]?$|^haCi?$/,
/jalab|djalab|^ja?lap$|^k[ou]t[ao]k(ba|$|im|i|in)|onangni|onengni|onagni|onangn|^sik(am(?!or)|ai|iS|tir|tim|ib)|^skai$|^siktir|^haromi|^kanjik|^fohiSa|amingni/,
/mazafak|^fak(iu|$|er|of|ing)|^fuk($|e|i|of|A|u$)|motherf|^biC$ass/];
const ENG=/fuck|fuk(k|er|ing)|shit(?!ak)|bitch|b1tch|cunt(?!h)|pussy|(^|[^a-z])dick(s?$|[^a-z]|head)|whore|(^|[^a-z])slut|asshole|nigg(a|er)|(^|[^a-z])(cock|ass|tits|fag|sex|anal|cum|rape)($|[^a-z])|porn|penis|hentai|sexy|faggot|wanker|boobs|dildo|blowjob|bastard|vagina|hitler|(^|[^a-z])nazi/;
const seen=(s,L)=>/[а-я]/.test(s)||[...s].every(c=>c in L||c==='i');
const vars=w=>{const o=new Set();for(const d of DIG){const s=w.replace(/\d{2,}/g,'').replace(/[0-9@$]/g,c=>d[c]??'');for(const t of[lat(cyr(s),'i','k','h'),lat(cyr(s).replace(/y/g,'u'),'i','k','h'),lat(cyr(s),'j','s','ks'),lat(cyr(s),'i','c','h'),...(seen(s,LOOK)?[lat(cyr(s.replace(/[a-z]/g,c=>LOOK[c]??c)),'i','k','h')]:[]),...(seen(s,LOOK2)?[lat(cyr(s.replace(/[a-z]/g,c=>LOOK2[c]??c)),'i','k','h')]:[])])o.add(dbl(t))}return[...o]};
function rude(name,extra=[]){const s=String(name).toLowerCase().normalize('NFC').replace(/ʻ|ʼ|'|`|’/g,''),T=s.split(/[^a-zа-яёіїєўқғҳ0-9@$]+/).filter(Boolean),L=T.map(t=>t.replace(/[0-9@$]/g,'').length),W=[...T];
  /* буквы через пробел или точку: с у к а */for(let i=0;i<T.length;i++){let a='';for(let j=i;j<T.length&&L[j]<=3;j++){a+=T[j];if(j>i)W.push(a)}}
  for(const w0 of W){const w=w0.replace(/^cooke?s?|bluebi|pueblo|^ebon|orthoped|encycloped|gown|trebuchet|sebasti/,'_');for(const d of DIG){const e=w.replace(/\d{2,}/g,'').replace(/[0-9@$]/g,c=>(d[c]??'').toLowerCase());if(ENG.test(e)||ENG.test(dbl(e)))return true}for(const v of vars(w)){const c=v.replace(OKW,'_');if(BAD.some(r=>r.test(c)))return true}}
  const k=key(name);return extra.some(x=>x&&k.includes(key(x)))}
/* одинаковые на вид названия считаем одним: Дубрава 7 = дубрава7 = Дубpaвa-7 */
function key(n){let s=String(n).toLowerCase().normalize('NFC').replace(/ё/g,'е').replace(/[^a-zа-яіїєўқғҳ0-9]/g,'');if(/[а-я]/.test(s))s=s.replace(/[a-z]/g,c=>LOOK[c]??c);return s}
const tidy=n=>String(n??'').normalize('NFC').replace(/[^A-Za-zА-Яа-яЁёІіЇїЄєЎўҚқҒғҲҳʻʼ’0-9 .\-]/g,'').replace(/\s+/g,' ').trim().slice(0,20);
/* пустая строка: название подходит */
function bad(n,extra){if(!String(n??'').trim())return'Сначала назови деревню';if(tidy(n)!==String(n).trim().replace(/\s+/g,' '))return'Можно только буквы, цифры, пробел и дефис';const l=(n.match(/\p{L}/gu)||[]).length;if(l<5)return`Нужно хотя бы 5 букв, сейчас ${l}`;if(!/[0-9]/.test(n))return'Добавь хотя бы одну цифру';if(rude(n,extra))return'Такое слово нельзя, придумай другое';return''}
return{bad,rude,key,tidy}})();
module.exports=NAME;
