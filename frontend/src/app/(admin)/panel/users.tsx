import { AdminOnly } from '../../../features/admin/components/AdminOnly';
import { UsersScreen } from '../../../features/admin/users/components/UsersScreen';

/** /panel/users (TG-78): the list of accounts, for administrators only. */
export default function UsersRoute() {
  return (
    <AdminOnly>
      <UsersScreen />
    </AdminOnly>
  );
}
