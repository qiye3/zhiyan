import test from 'node:test';
import assert from 'node:assert/strict';
import { initial } from '../src/seed.js';
import { libraryDirectories, isBuiltInModule } from '../src/workspace/library.js';
import { validateSnapshot } from '../src/storage/validation.js';

test('library adds custom root directories without mixing in terms or nested folders', () => {
  const nodes = structuredClone(initial);
  const directory = {
    id:'custom_folder',title:'自建目录',type:'module',parent:null,body:'',status:'待研究',
    tags:[],props:{},relations:[],history:[],custom:true,
  };
  nodes.custom_folder = directory;
  nodes.nested = {...directory,id:'nested',parent:'custom_folder'};
  nodes.term = {...directory,id:'term',type:'article',props:{term_entry:'1'}};
  assert.equal(libraryDirectories(nodes).at(-1),directory);
  assert.equal(libraryDirectories(nodes).some(page => ['nested','term','companies'].includes(page.id)),false);
  assert.equal(libraryDirectories(nodes,['custom_folder']).includes(directory),false);
  assert.equal(libraryDirectories(nodes,['custom_folder'],true).includes(directory),true);
  assert.equal(isBuiltInModule(directory),false);
  assert.equal(isBuiltInModule(nodes.macro),true);
  validateSnapshot({format:'zhiyan-prototype-v1',nodes,fav:[],customAttrs:[],dark:false});
  directory.deleted = true;
  assert.equal(libraryDirectories(nodes,[],true).includes(directory),false);
});
