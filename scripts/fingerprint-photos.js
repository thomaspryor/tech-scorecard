#!/usr/bin/env node
// Renames product photos to content-hashed names and updates data/products.json (fingerprintPhotos in
// scripts/lib/product-image.js), so a new or restyled photo always reaches visitors at once instead of a cached old one.
// Runs in the daily refresh and the photo studio workflow after photos are written. Safe to run any time.
const { DATA_DIR, loadData, writeData } = require('./lib/data-files');
const { fingerprintPhotos } = require('./lib/product-image');

const data = loadData();
const changed = fingerprintPhotos(data.products);
if (changed) writeData(DATA_DIR, { products: data.products });
console.log(`photos: ${changed} product(s) now point at new photo files`);
