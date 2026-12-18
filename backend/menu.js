const groups=[...document.querySelectorAll('details')];
document.addEventListener('click',event=>{
 for(const group of groups)if(!group.contains(event.target))group.open=false;
});
document.addEventListener('keydown',event=>{
 if(event.key==='Escape')for(const group of groups)group.open=false;
});
