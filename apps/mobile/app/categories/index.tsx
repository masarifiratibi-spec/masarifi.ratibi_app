import React from 'react';
import { CategoryListScreen } from '@/features/categories/CategoryListScreen';
const Overview = React.memo(CategoryListScreen);

export default function CategoriesRoute() {
  return <Overview />;
}
