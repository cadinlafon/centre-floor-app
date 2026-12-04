import { NavLink } from 'react-router-dom';
import { NavLinks } from './ui';

export default function BillingTabs() {
  return <NavLinks role="navigation" aria-label="Billing"><NavLink to="/billing">💳 Billing</NavLink><NavLink to="/subscription">🔁 Subscription</NavLink></NavLinks>;
}
