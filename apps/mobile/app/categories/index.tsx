import React from 'react';
import { CategoryAppBar } from '@/features/categories/CategoryAppBar';
import { CategoryListScreen } from '@/features/categories/CategoryListScreen';
export default function CategoriesRoute() {
  return (
    <>
      <CategoryAppBar />
      <CategoryListScreen />
    </>
  );
}
