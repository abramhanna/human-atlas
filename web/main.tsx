import {useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import Home from '../app/page';
import ActionsPage from '../app/actions/page';
import '../app/globals.css';

// The Actions page is the default; the original anatomy atlas is at #/atlas.
// Each page loads only its own model, so opening Actions never downloads the full atlas.
const route=()=>location.hash.startsWith('#/atlas')?'atlas':'actions';
function App(){
 const [page,setPage]=useState(route);
 useEffect(()=>{const update=()=>setPage(route());addEventListener('hashchange',update);return()=>removeEventListener('hashchange',update);},[]);
 useEffect(()=>{document.title=page==='atlas'?'Human Atlas':'Human Atlas · Muscles in Action';},[page]);
 return page==='atlas'?<Home key="atlas"/>:<ActionsPage key="actions"/>;
}
createRoot(document.getElementById('root')!).render(<App/>);
