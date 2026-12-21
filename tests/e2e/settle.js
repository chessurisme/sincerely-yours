// Lets fades and slides end before axe measures colors. An animation's
// finished promise can stay pending (one that is stopped or started again
// before its frame comes), which once held a whole scan until the timeout, so
// the wait has a cap and then ends what is still running.
export async function settle(page) {
	await page.evaluate(async () => {
		const ending = () => document.getAnimations().filter((animation) => animation.playState !== "finished" && animation.effect?.getComputedTiming().iterations !== Infinity);
		await Promise.race([Promise.all(ending().map((animation) => animation.finished.catch(() => {}))), new Promise((done) => setTimeout(done, 2000))]);
		for (const animation of ending()) try { animation.finish(); } catch { /* an animation with no end can't be finished */ }
	});
}
