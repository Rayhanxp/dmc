<!-- বাংলায় লিখুন (English technical terms ঠিক আছে)। খালি অংশ মুছে দিন। -->

## কী হলো

## প্রথমে চালাতে হবে (SQL)
<!-- নতুন migration ফাইলের নাম, অথবা "কিছু নেই" -->

## Manual check

## Test results
- [ ] `npx tsc --noEmit` · `npx next lint` · `npx next build`
- [ ] `npm run test:unit` · `npm run test:db` · `npm run i18n:check`

## Performance (docs/plans/performance-budget.md)
- [ ] নতুন/বদলানো প্রতিটি list server-side paginated (default 25–50, max 100), unbounded select নেই
- [ ] Total/aggregate database-এ হিসাব হয় (JS-এ row যোগ করা হয় না)
- [ ] নতুন filter/sort/join column-এ index আছে (নতুন migration-সহ)
- [ ] প্রতি page ≤ 6 query, loop-এর ভেতরে query নেই (N+1 নেই)
- [ ] বদলানো route-গুলোর First Load JS (`next build` টেবিল থেকে), সব ≤ 170 kB:

| Route | First Load JS |
|---|---|

## Screenshots
<!-- bn/en × light/dark × 1440/390, artboard থাকলে পাশাপাশি -->
