import { AdminOnly } from '../../../features/admin/components/AdminOnly';
import { UserActions } from '../../../features/admin/users/components/UserActions';
import { UsersScreen } from '../../../features/admin/users/components/UsersScreen';

/** /panel/users (TG-78): the list of accounts, for administrators only. */
export default function UsersRoute() {
  return (
    <AdminOnly>
      <UsersScreen renderActions={(user, screen) => <UserActions user={user} {...screen} />} />
    </AdminOnly>
  );
}
