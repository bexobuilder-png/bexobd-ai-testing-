import { filterAndPaginateSnapshotProducts, CatalogPublicSnapshot } from './catalogAndMedia';

async function runRegressionTests() {
  console.log('Running catalogAndMedia subcategory filter regression tests...');

  // Mock snapshot containing production-shaped sub_id / main_id rows, composite category/sub rows, and products with category_id UUIDs.
  const categories = [
    { id: 'cat-elec-uuid', kind: 'category', slug: 'electronics', name: 'Electronics', is_active: true },
    { id: 'cat-hoodie-uuid', kind: 'category', slug: 'solid-hoodie', name: 'Solid Hoodie', is_active: true },
  ];

  const subcategories = [
    { sub_id: 'sub-powerbank-uuid', main_id: 'cat-elec-uuid', slug: 'electronics---power-bank', name: 'Power-Bank', is_active: true },
    { sub_id: 'sub-headphones-uuid', main_id: 'cat-elec-uuid', slug: 'electronics---headphones', name: 'Headphones', is_active: true },
    { sub_id: 'sub-elecdevices-uuid', main_id: 'cat-elec-uuid', slug: 'electronics---electronics-devices', name: 'Electronics devices', is_active: true },
    { sub_id: 'sub-hoodie-uuid', main_id: 'cat-hoodie-uuid', slug: 'solid-hoodie---solid-hoodie', name: 'Solid Hoodie', is_active: true },
  ];

  const products: Array<Record<string, any>> = [];

  // Generate 16 Power-Bank products
  for (let i = 1; i <= 16; i++) {
    products.push({
      id: `prod-pb-${i}`,
      name: `Power Bank ${i}`,
      slug: `power-bank-${i}`,
      category_id: 'sub-powerbank-uuid',
      is_active: true,
      sort_order: i,
    });
  }

  // Generate 41 Headphones products
  for (let i = 1; i <= 41; i++) {
    products.push({
      id: `prod-hp-${i}`,
      name: `Headphone ${i}`,
      slug: `headphone-${i}`,
      category_id: 'sub-headphones-uuid',
      is_active: true,
      sort_order: i,
    });
  }

  // Generate 42 Electronics devices products
  for (let i = 1; i <= 42; i++) {
    products.push({
      id: `prod-ed-${i}`,
      name: `Electronics Device ${i}`,
      slug: `electronics-device-${i}`,
      category_id: 'sub-elecdevices-uuid',
      is_active: true,
      sort_order: i,
    });
  }

  // Generate 245 Solid Hoodie products
  for (let i = 1; i <= 245; i++) {
    products.push({
      id: `prod-sh-${i}`,
      name: `Solid Hoodie ${i}`,
      slug: `solid-hoodie-${i}`,
      category_id: 'sub-hoodie-uuid',
      is_active: true,
      sort_order: i,
    });
  }

  const snapshot: CatalogPublicSnapshot = {
    version: 'test-v1',
    hash: 'testhash',
    generated_at: new Date().toISOString(),
    total_active_products: products.length,
    products,
    categories,
    subcategories,
    category_counts: [],
    banners: [],
    public_settings: {},
    versions: {},
  };

  // Test 1: Power-Bank (expect 16)
  const urlPb = new URL('https://example.com/api/catalog?main_category_id=electronics&subcategory_slug=power-bank');
  const resPb = filterAndPaginateSnapshotProducts(snapshot, urlPb);
  console.log(`Power-Bank count: ${resPb.totalCount} (Expected: 16)`);
  if (resPb.totalCount !== 16) throw new Error(`Power-Bank test failed: expected 16, got ${resPb.totalCount}`);

  // Test 2: Headphones (expect 41)
  const urlHp = new URL('https://example.com/api/catalog?main_category_id=electronics&subcategory_slug=headphones');
  const resHp = filterAndPaginateSnapshotProducts(snapshot, urlHp);
  console.log(`Headphones count: ${resHp.totalCount} (Expected: 41)`);
  if (resHp.totalCount !== 41) throw new Error(`Headphones test failed: expected 41, got ${resHp.totalCount}`);

  // Test 3: Electronics devices (expect 42)
  const urlEd = new URL('https://example.com/api/catalog?main_category_id=electronics&subcategory_slug=electronics-devices');
  const resEd = filterAndPaginateSnapshotProducts(snapshot, urlEd);
  console.log(`Electronics devices count: ${resEd.totalCount} (Expected: 42)`);
  if (resEd.totalCount !== 42) throw new Error(`Electronics devices test failed: expected 42, got ${resEd.totalCount}`);

  // Test 4: Solid Hoodie (expect 245)
  const urlSh = new URL('https://example.com/api/catalog?main_category_id=solid-hoodie&subcategory_slug=solid-hoodie');
  const resSh = filterAndPaginateSnapshotProducts(snapshot, urlSh);
  console.log(`Solid Hoodie count: ${resSh.totalCount} (Expected: 245)`);
  if (resSh.totalCount !== 245) throw new Error(`Solid Hoodie test failed: expected 245, got ${resSh.totalCount}`);

  // Test 5: Explicit category_ids UUID fallback even if composite slug fails (keep matching UUID, do not return empty)
  const urlExplicit = new URL('https://example.com/api/catalog?category_ids=sub-powerbank-uuid');
  const resExplicit = filterAndPaginateSnapshotProducts(snapshot, urlExplicit);
  console.log(`Explicit category_ids count: ${resExplicit.totalCount} (Expected: 16)`);
  if (resExplicit.totalCount !== 16) throw new Error(`Explicit category_ids test failed: expected 16, got ${resExplicit.totalCount}`);

  // Test 6: Strict parent/subcategory boundaries (mismatched subcategory should return empty or not broaden)
  const urlMismatched = new URL('https://example.com/api/catalog?main_category_id=solid-hoodie&subcategory_slug=power-bank');
  const resMismatched = filterAndPaginateSnapshotProducts(snapshot, urlMismatched);
  console.log(`Mismatched subcategory count: ${resMismatched.totalCount} (Expected: 0)`);
  if (resMismatched.totalCount !== 0) throw new Error(`Mismatched subcategory test failed: expected 0, got ${resMismatched.totalCount}`);

  console.log('ALL REGRESSION TESTS PASSED SUCCESSFULLY!');
}

runRegressionTests().catch((err) => {
  console.error('Regression test failed:', err);
  process.exit(1);
});
