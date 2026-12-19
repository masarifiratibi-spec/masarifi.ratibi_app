import React from 'react';

import { AccountListScreen } from '@/features/accounts/AccountListScreen';

const Overview = React.memo(AccountListScreen);

export default function AccountsRoute() {
  return <Overview />;
}
