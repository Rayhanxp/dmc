## কী হলো

<!-- সংক্ষেপে, বাংলায়। Screenshot (Artboard | English | বাংলা, 1440 + 390, light + dark)। -->

## প্রথমে চালাতে হবে (SQL)

<!-- নতুন migration ফাইলের নাম, নইলে "কিছু নেই"। -->

## Test results

- [ ] `npx tsc --noEmit` · `npx next lint` · `npm run test:unit` · `npm run i18n:check`
- [ ] `cd supabase/tests && npm run test:db`
- [ ] `npx next build` (`/dev/*` production-এ নেই)

## Performance check ([budget](../docs/plans/performance-budget.md))

- [ ] প্রতিটি নতুন/বদলানো list server-side paginated (25–50), কোনো unbounded select নেই
- [ ] যোগফল/গণনা DB-তে (NUMERIC view/function), JS-এ টাকা যোগ নেই
- [ ] নতুন filter/sort/join column-এর index আছে (migration-এ)
- [ ] কোনো N+1 নেই; প্রতি পাতায় ≤ 8 query, সমান্তরালে
- [ ] Heavy library (chart, exceljs, pdf-lib) shared bundle-এ নেই
- [ ] বদলানো route-গুলোর First Load JS (build output থেকে): <!-- /route: আগে → পরে kB -->
- [ ] কোনো dummy data আসল database-এ যায়নি
