"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/lib/hooks/use-toast";
import { useToggleDelete } from "@/lib/hooks/useToggleDelete";
import { apiClient } from "@/services/api-client";
import type { PartnerAccountWithEntities, PartnersWithAccounts } from "@/services/partners";
import type { AccountItem } from "@/store/accountListStore";
import { AddPartnerAccountDialog } from "./addPartnerAccountDialog";
import { PartnerAccountsList, replaceEditedAccount } from "./partnerAccountsList";
import { PartnerForm } from "./partnerForm";

const toAccountItem = (acc: any, entityId: number): AccountItem => {
  const rel = "entities" in acc ? (acc.entities as any[]).find((item) => item.entity_id === entityId) : undefined;
  return {
    ...acc,
    is_default: rel?.is_default ?? acc.is_default ?? false,
    is_visible: rel?.is_visible ?? acc.is_visible ?? true,
    is_deleted: rel?.is_deleted ?? acc.is_deleted ?? false,
  } as AccountItem;
};

export const PartnerEditModal = ({
  open,
  onOpenChange,
  partner,
  entityId,
  onAccountUpdated,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  partner: PartnersWithAccounts;
  entityId: number;
  onAccountUpdated: (previousId: number, updated: PartnerAccountWithEntities) => void;
  onSaved: () => void;
}) => {
  const t = useTranslations("adminPartners");
  const [accounts, setAccounts] = useState<AccountItem[]>(
    partner.partner_account_number.map((item) => toAccountItem(item, entityId)),
  );
  const [loadingAccId, setLoadingAccId] = useState<number | null>(null);
  const [addAccountOpen, setAddAccountOpen] = useState(false);

  const mutateAccounts = (fn: (arr: AccountItem[]) => AccountItem[]) => setAccounts((prev) => fn(prev));

  const toggleDeleteAccount = useToggleDelete({
    apiFn: apiClient.partners.deleteAccount,
    mutateFn: (id, is_deleted, _entityId) =>
      mutateAccounts((arr) => arr.map((a) => (a.id === id ? { ...a, is_deleted } : a))),
    getEntityState: (id, _entityId) => accounts.find((a) => a.id === id)?.is_deleted ?? false,
    messages: {
      delete: "Счёт удалён",
      restore: "Счёт восстановлен",
      error: "Ошибка при обновлении счёта",
    },
  });

  const handleSetDefault = async (accId: number, checked: boolean) => {
    setLoadingAccId(accId);
    try {
      await apiClient.partners.setDefaultAccount(accId, entityId, checked);
      mutateAccounts((arr) => arr.map((a) => ({ ...a, is_default: checked ? a.id === accId : false })));
      toast.success(checked ? "Счёт назначен основным" : "Счёт больше не основной");
    } catch {
      toast.error(checked ? "Не удалось назначить счёт" : "Не удалось снять счёт");
    } finally {
      setLoadingAccId(null);
    }
  };

  const handleUpdateAccount = (previousId: number, updated: PartnerAccountWithEntities) => {
    mutateAccounts((arr) => replaceEditedAccount(arr, previousId, updated));
    onAccountUpdated(previousId, updated);
  };

  const handleAccountAdded = (account: AccountItem) => {
    setAccounts((prev) => {
      const existingIndex = prev.findIndex((item) => item.id === account.id);
      if (existingIndex === -1) {
        return [...prev, account];
      }

      return prev.map((item) => (item.id === account.id ? account : item));
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[860px]">
        <DialogHeader>
          <DialogTitle>{t("editTitle")}</DialogTitle>
        </DialogHeader>

        <PartnerForm
          mode="edit"
          entityId={entityId}
          initialValues={{
            id: partner.id,
            full_name: partner.full_name,
            short_name: partner.short_name,
            edrpou: partner.edrpou,
            bank_account: accounts.find((a) => a.is_default)?.bank_account ?? "",
          }}
          onSaved={() => {
            onSaved();
            onOpenChange(false);
          }}
          onCancel={() => onOpenChange(false)}
        />

        <PartnerAccountsList
          accounts={accounts}
          loadingId={loadingAccId}
          showDeleted={true}
          showHidden={true}
          onSetDefault={(accId, checked) => handleSetDefault(accId, checked)}
          onDelete={toggleDeleteAccount}
          onUpdateAccount={handleUpdateAccount}
          entityId={entityId}
        />

        <Button variant="ghost" onClick={() => setAddAccountOpen(true)}>
          {t("openAddAccount")}
        </Button>
      </DialogContent>

      <AddPartnerAccountDialog
        entityId={entityId}
        onAccountAdded={handleAccountAdded}
        onOpenChange={setAddAccountOpen}
        open={addAccountOpen}
        partner={partner}
      />
    </Dialog>
  );
};
