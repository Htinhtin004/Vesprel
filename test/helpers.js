import { makeDemoUser, makeEmptyUser } from '../shared/demo.js';
export const TODAY = '2026-12-01';
export const demo = (today = TODAY) => makeDemoUser(today, 'test-demo');
export const empty = () => makeEmptyUser('test-empty', 'Test');
