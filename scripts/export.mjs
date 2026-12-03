import { cpSync, mkdirSync } from 'node:fs';
mkdirSync('dist', {recursive:true});
cpSync('apps/web/out','dist',{recursive:true});

