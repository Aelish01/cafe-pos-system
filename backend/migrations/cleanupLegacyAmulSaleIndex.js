module.exports = async function cleanupLegacyAmulSaleIndex(AmulSale) {
  let indexes;
  try {
    indexes = await AmulSale.collection.indexes();
  } catch (error) {
    if (error?.code === 26 || error?.codeName === 'NamespaceNotFound') return [];
    throw error;
  }

  const legacyInvoiceIndexes = indexes.filter(index =>
    index.unique === true &&
    index.key?.invoice === 1 &&
    Object.keys(index.key).length === 1
  );

  const removedIndexes = [];
  for (const index of legacyInvoiceIndexes) {
    try {
      await AmulSale.collection.dropIndex(index.name);
      removedIndexes.push(index.name);
    } catch (error) {
      if (error?.code !== 27 && error?.codeName !== 'IndexNotFound') throw error;

      const currentIndexes = await AmulSale.collection.indexes();
      if (currentIndexes.some(current => current.name === index.name)) throw error;
    }
  }

  return removedIndexes;
};
