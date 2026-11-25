import {expect,test} from 'bun:test';
import {
  analysisFilterDefaults,createAnalysisStats,matchAnalysisHands,
  readSharedAnalysisFilters,sharedAnalysisFilters,
} from '../app/actions/analyze/public/analysis-stats.js';

test('sharing a saved filter exports only generic conditions, never hand/card selectors or preset name',()=>{
  let saved=null;
  const profiles=createAnalysisStats(()=>({getItem:()=>saved,setItem:(_key,value)=>{saved=value;}}));
  profiles.save('Synthetic private preset',{
    analysisStatus:'graded',analysisAction:'raise',analysisSearch:'#987654',
    analysisCards:'AsKh',analysisPotType:'3-bet pot',analysisMin:' 1.50 ',
  });
  const before=saved;
  const params=sharedAnalysisFilters({...profiles.active(),review:true,raw:'synthetic hand'});
  expect(params.toString()).toBe('filters=1&status=graded&minLoss=1.5&riverAction=raise&pot=3-bet+pot');
  const filters=readSharedAnalysisFilters('?'+params);
  expect(filters).toEqual({
    ...analysisFilterDefaults,analysisStatus:'graded',analysisMin:'1.5',
    analysisAction:'raise',analysisPotType:'3-bet pot',
  });
  const hand=(id,status,loss)=>({id,analysis:{status,loss,potType:'3-bet pot',streetActions:{river:['raise']}}});
  const target=hand('1','graded',1.5);
  expect(matchAnalysisHands([target,hand('2','graded',1.49),hand('3','ungraded',50)],filters)).toEqual([target]);
  expect(saved).toBe(before);
  expect(profiles.activeName()).toBe('Synthetic private preset');
  expect(profiles.active().analysisSearch).toBe('#987654');
});

test('a marked default link is distinct from no URL; invalid and sensitive params are ignored',()=>{
  expect(readSharedAnalysisFilters('status=graded')).toBeNull();
  expect(readSharedAnalysisFilters('filters=2&status=graded')).toBeNull();
  expect(readSharedAnalysisFilters(sharedAnalysisFilters({}).toString())).toEqual(analysisFilterDefaults);
  expect(readSharedAnalysisFilters('filters=1&status=garbage&minLoss=-7&position=OOP&search=123&cards=Ah&analysisSearch=123&analysisCards=Ah'))
    .toEqual({...analysisFilterDefaults,analysisPosition:'OOP'});
});
