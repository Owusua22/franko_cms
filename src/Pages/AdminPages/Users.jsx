// src/Pages/AdminPages/Users.jsx
/* ==========================================================================
   Franko Trading CMS — Admin Users page (restyled to the shared design
   system: standardised table, search, skeleton/empty/error states).
   Behaviour preserved: fetchUsers thunk (now cached in userSlice so
   revisiting the page within the TTL does not re-request), client-side
   search over name/contact/position/email/address, pagination.
   ========================================================================== */
import { useEffect, useState, useMemo, useCallback } from "react";
import { useDispatch, useSelector } from "react-redux";
import { fetchUsers } from "../../Redux/Slice/userSlice";
import { Table, Avatar } from "antd";
import { Users as UsersIcon, Search } from "lucide-react";
import {
  PageHeader,
  TableSkeleton,
  EmptyState,
  ErrorState,
} from "../../Component/ui/UiKit";
import { formatInt } from "../../utils/formatters";

const Users = () => {
  const dispatch = useDispatch();
  const { users = [], loading, error } = useSelector((state) => state.user);

  const [searchText, setSearchText] = useState("");

  // Load all users on mount (cached in the slice — revisits are instant)
  useEffect(() => {
    dispatch(fetchUsers());
  }, [dispatch]);

  const handleRefresh = useCallback(() => {
    dispatch(fetchUsers());
  }, [dispatch]);

  const filteredUsers = useMemo(() => {
    if (!searchText) return users;

    const lower = searchText.toLowerCase();
    return users.filter((user) =>
      [user?.fullName, user?.contact, user?.position, user?.email, user?.address]
        .filter(Boolean)
        .some((field) => field.toLowerCase().includes(lower))
    );
  }, [users, searchText]);

  const columns = useMemo(
    () => [
      {
        title: "Name",
        dataIndex: "fullName",
        key: "fullName",
        render: (name) => (
          <div className="flex items-center gap-3">
            <Avatar size={34} style={{ backgroundColor: "#e6f2ec", color: "#006838", fontWeight: 700 }}>
              {String(name || "?").charAt(0).toUpperCase()}
            </Avatar>
            <span className="font-medium text-gray-900">{name || "—"}</span>
          </div>
        ),
      },
      { title: "Email", dataIndex: "email", key: "email", render: (v) => v || "—" },
      { title: "Contact", dataIndex: "contact", key: "contact", render: (v) => v || "—" },
      { title: "Address", dataIndex: "address", key: "address", render: (v) => v || "—" },
      {
        title: "Position",
        dataIndex: "position",
        key: "position",
        render: (position) =>
          position ? (
            <span className="fk-badge bg-franko-green-light text-franko-green">{position}</span>
          ) : (
            "—"
          ),
      },
    ],
    []
  );

  const initialLoading = loading && users.length === 0;

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Users"
        subtitle="Manage CMS staff accounts and positions"
      >
        <span className="text-sm text-gray-500">
          <span className="font-semibold text-franko-green">{formatInt(filteredUsers.length)}</span>{" "}
          of {formatInt(users.length)} users
        </span>
      </PageHeader>

      <div className="fk-card p-4 mb-4">
        <div className="relative max-w-md">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden="true" />
          <input
            type="text"
            className="fk-input pl-9"
            placeholder="Search by name, contact number, email, or position"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            aria-label="Search users"
          />
        </div>
      </div>

      {error ? (
        <div className="fk-card">
          <ErrorState
            title="Couldn't load users"
            message={typeof error === "string" ? error : error?.message}
            onRetry={handleRefresh}
            retrying={loading}
          />
        </div>
      ) : initialLoading ? (
        <TableSkeleton rows={8} cols={5} />
      ) : filteredUsers.length > 0 ? (
        <div className="fk-table-wrap p-0">
          <Table
            dataSource={filteredUsers.map((user, index) => ({
              ...user,
              key: user.uuserid || index, // unique key per row
            }))}
            columns={columns}
            loading={loading}
            pagination={{
              defaultPageSize: 10,
              showSizeChanger: true,
              showTotal: (total, range) => `${range[0]}-${range[1]} of ${total} users`,
            }}
            size="middle"
            scroll={{ x: 720 }}
          />
        </div>
      ) : (
        <div className="fk-card">
          <EmptyState
            icon={UsersIcon}
            title={searchText ? "No users match your search" : "No users found"}
            text={searchText ? "Try a different name, email or position." : ""}
          />
        </div>
      )}
    </div>
  );
};

export default Users;
