"use strict";
const MX_CONFIG={prelaunch:true,checkoutEnabled:false,contactEnabled:true};
const mobileButton=document.querySelector('.menu-toggle');
const nav=document.querySelector('.main-nav');
if(mobileButton&&nav){
 const close=()=>{nav.classList.remove('open');mobileButton.setAttribute('aria-expanded','false')};
 mobileButton.addEventListener('click',()=>{const opening=!nav.classList.contains('open');nav.classList.toggle('open',opening);mobileButton.setAttribute('aria-expanded',String(opening));});
 nav.querySelectorAll('a').forEach(a=>a.addEventListener('click',close));
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&nav.classList.contains('open')){const restore=nav.contains(document.activeElement);close();if(restore)mobileButton.focus()}});
 document.addEventListener('click',e=>{if(!nav.contains(e.target)&&!mobileButton.contains(e.target))close()});
}
// Checkout remains disabled until written project orders and production payment controls are verified.
// Smith.ai Live Chat — MX Continuity public pages only.
 // Chat service is billed separately by Smith.ai; installation does not change MX checkout settings.
 (function installSmithAiChat(){
   if(window.SMITH?.smithChatAccount==="61dbafef-826c-45bc-a7a3-055fe772f8b0")return;
   // Don't load the vendor's timers or restore an open chat on page load.
   const launcher=document.createElement('button');
   launcher.type='button';
   launcher.className='mx-chat-launcher';
   launcher.setAttribute('aria-label','Open live chat');
   launcher.innerHTML='<svg aria-hidden="true" width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="M21 11.5a9 8.5 0 0 1-9 8.5 10 10 0 0 1-4-.9L3 21l1.4-5A8.5 8.5 0 0 1 3 11.5a9 8.5 0 1 1 18 0Z"/><path d="M8 10h8m-8 4h5"/></svg>';
   document.body.appendChild(launcher);
   launcher.addEventListener('click',loadChat,{once:true});

   function loadChat(){
     launcher.disabled=true;
     launcher.setAttribute('aria-busy','true');
     launcher.setAttribute('aria-label','Loading live chat');
     window.SMITH=window.SMITH||{};
     window.SMITH.smithChatAccount="61dbafef-826c-45bc-a7a3-055fe772f8b0";
     window.SMITH.baseUrl="https://app.smith.ai";
     const script=document.createElement("script");
     script.async=true;
     script.type="text/javascript";
     script.src="https://app.smith.ai/chat/widget-latest.js";
     // Repair known accessibility defects in the embedded chat's host-page markup.
     // Preserve the chat service and its behavior; do not alter its network requests.
     const repairChatAccessibility=()=>{
       document.querySelectorAll('button.standard-position-action-btn').forEach(button=>{
         if(!button.getAttribute('aria-label')&&!button.getAttribute('aria-labelledby')&&!button.textContent.trim())button.setAttribute('aria-label',button.getAttribute('title')||'Live chat');
       });
       document.querySelectorAll('.proactive-avatar-status-badge').forEach(badge=>{
         if(badge.style.getPropertyValue('color')!=='rgb(12, 35, 20)'||badge.style.getPropertyPriority('color')!=='important')badge.style.setProperty('color','#0c2314','important');
       });
       document.querySelectorAll('[data-testid^="tiled-avatar-"] img.img').forEach(img=>{
         // These are decorative tiled team portraits, not individual contact controls.
         if(!img.hasAttribute('alt')&&!img.hasAttribute('aria-label')&&!img.hasAttribute('aria-labelledby'))img.setAttribute('alt','');
       });
     };
     const observer=new MutationObserver(repairChatAccessibility);
     observer.observe(document.body,{childList:true,subtree:true});
     let failed=false;
     const timeout=setTimeout(unavailable,15000);
     function unavailable(){
       if(failed || !launcher.isConnected)return;
       failed=true;
       clearTimeout(timeout);
       observer.disconnect();
       launcher.disabled=false;
       launcher.removeAttribute('aria-busy');
       launcher.textContent='Chat unavailable · Email us';
       launcher.setAttribute('aria-label','Chat unavailable. Email MX Continuity');
       launcher.addEventListener('click',()=>{
         location.href='mailto:TheUrbanMatrixLab@outlook.com?subject=MX%20Continuity%20Help';
       });
     }
     script.addEventListener('error',unavailable,{once:true});
     script.addEventListener('load',()=>{
       const chat=window.SMITH.chat;
       if(!chat?.onWidgetInitialized || !chat.setVisibility)return unavailable();
       chat.onWidgetInitialized(()=>{
         if(!launcher.isConnected)return;
         if(failed){chat.setVisibility(false);return;}
         clearTimeout(timeout);
         try{chat.setVisibility(true,true);}catch{unavailable();return;}
         launcher.remove();
         repairChatAccessibility();
       });
     },{once:true});
     document.head.appendChild(script);
     repairChatAccessibility();
   }
 })();
