import {identify} from './client.mjs'

const official=page=>!page.isClosed()&&new URL(page.url()).origin==='https://app.mediatrack.cn'
const enter=/^(进入|进入团队|进入工作台|进入分秒帧|进入空间|切换至该团队)$/
const visibleName=(page,name)=>page.getByText(name,{exact:true}).filter({visible:true})

// A team list may have an explicit entry button per row. Never use another
// row's button or choose a team by position.
export async function enterTeam(page,team,teams){
 if(!official(page)||!team.name?.trim())throw Error('team')
 const label=visibleName(page,team.name)
 await label.waitFor({state:'visible',timeout:5000})
 const others=teams.filter(t=>t!==team).map(t=>t.name)
 let row=label
 for(let depth=0;depth<6;depth++){
  row=row.locator('..')
  const distinct=await row.evaluate((el,others)=>!['BODY','HTML'].includes(el.tagName)&&
   !others.some(name=>el.innerText.split('\n').some(line=>line.trim()===name)),others)
  if(!distinct)break
  const button=row.getByText(enter).filter({visible:true})
  if(await button.count()===1){
   await button.click({timeout:3500})
   return
  }
 }
 await label.click({timeout:4000})
}

// Keep polling the same choice through SPA redirects and new tabs. Only a
// matching org and member from the official application can finish login.
export async function selectedIdentity(slot){
 const selection=slot.selection
 const pages=slot.context.pages().filter(official).reverse()
 for(const page of pages){
  const profile=await identify(page).catch(()=>null)
  if(profile?.team===selection.id&&official(page)){
   slot.page=page
   return profile
  }
 }
 const age=Date.now()-selection.at
 if(age>1500&&!selection.confirmed&&official(slot.page)){
  const page=slot.page
  const name=slot.teams.find(t=>String(t.id)===selection.id).name
  const active=page.locator('[aria-selected="true"],[aria-checked="true"],label:has(input:checked)').filter({has:visibleName(page,name)})
  const next=page.getByRole('button',{name:/^(进入团队|进入分秒帧|进入工作台|进入空间|下一步|确认选择)$/})
  if(await active.count()===1&&await next.count()===1&&await next.isEnabled()){
   selection.confirmed=true
   await next.click({timeout:2500}).catch(()=>{})
  }
 }
 if(age>4500&&!selection.checkedHome){
  selection.checkedHome=true
  const home=await slot.context.newPage()
  await home.goto('https://app.mediatrack.cn/',{waitUntil:'domcontentloaded',timeout:8000}).catch(()=>{})
 }
 if(age>9000&&!selection.diagnosed){
  selection.diagnosed=true
  // Log fixed categories only. No team names, user data, page text or URLs.
  for(const page of pages){
   const state=await page.evaluate(()=>{
    const body=document.body.innerText
    return {chooser:/选择团队|加入团队|选择工作空间/.test(body),action:/进入团队|进入空间|进入分秒帧|进入工作台|下一步/.test(body),
     login:/扫码登录/.test(body),projects:/项目列表|创建项目/.test(body),challenge:/安全验证|验证码/.test(body),
     dialog:!!document.querySelector('[role=dialog]')}
   }).catch(()=>null)
   console.warn('team login pending',JSON.stringify(state))
  }
 }
 return null
}
