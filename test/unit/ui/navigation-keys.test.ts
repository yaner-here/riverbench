import {test,expect} from 'bun:test';
import {navigationLinkIndex} from '../../../app/ui/public/navigation/keyboard.ts';

test('disclosure navigation retains normal tab and wraps up/down across the guide link',()=>{
  // The Study panel includes five destinations plus its guide in normal DOM order.
  expect(navigationLinkIndex('ArrowDown',4,6)).toBe(5);
  expect(navigationLinkIndex('ArrowDown',5,6)).toBe(0);
  expect(navigationLinkIndex('ArrowUp',0,6)).toBe(5);
  expect(navigationLinkIndex('Home',3,6)).toBe(0);
  expect(navigationLinkIndex('End',3,6)).toBe(5);
  for(const key of ['Tab','Escape','Enter','ArrowLeft','ArrowRight']){
    expect(navigationLinkIndex(key,3,6)).toBeNull();
  }
  expect(navigationLinkIndex('ArrowUp',-1,0)).toBeNull();
});
