export const TEST_BOTS = ['test2', 'test3', 'test4', 'test5', 'test6'] as const;
export const isTestBot = (id: string) => (TEST_BOTS as readonly string[]).includes(id);
export const canUseTestBots = (role: unknown) => role === 'ADMIN' || role === 'OWNER';

export const isRestrictedBot = (id: string) => isTestBot(id) || id === 'math_route';
