// BILGON — 🏭 Production section (screen prod.js mein hai; yahan stock se jodne wala hissa)
import * as C from './core.js';
import { makeProd } from './prod.js';
import { invWatch, joinProd } from './inventory.js';
const PD = makeProd({...C, tab: 'prod:all', role: () => C.S.role, onWatch: () => invWatch(() => {}), join: joinProd});
export const SECTION = {key: 'prod', label: 'Production', icon: '🏭', tabs: [{k: 'all', label: 'Production', roles: ['owner', 'head', 'store'], open: () => { C.loading(); PD.watch(); }}]};
