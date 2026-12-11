import * as handler from "@api/partners/account/route";
import { testApiHandler } from "next-test-api-route-handler";
import { Roles } from "@/constants/roles";

jest.mock("@/prisma/prisma-client", () => ({
  __esModule: true,
  default: {
    partners_on_entities: { findMany: jest.fn() },
    partner_account_numbers_on_entities: {
      create: jest.fn(),
      updateMany: jest.fn(),
      upsert: jest.fn(),
      delete: jest.fn(),
    },
    documents: { updateMany: jest.fn() },
    template: { updateMany: jest.fn() },
    user: { findUnique: jest.fn(), count: jest.fn() },
    api_request_log: { create: jest.fn().mockResolvedValue(null) },
    $transaction: jest.fn(() => Promise.resolve()),
    partner_account_number: {
      findFirst: jest.fn(),
      create: jest.fn(),
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      update: jest.fn(),
    },
    $disconnect: jest.fn(),
  },
}));

jest.mock("next-auth", () => ({
  getServerSession: jest.fn(() => Promise.resolve({ user: { id: 1, role: Roles.ADMIN } })),
}));

jest.mock("@/lib/authOptions", () => ({ authOptions: {} }));
jest.mock("@/lib/logs/logApiRequest", () => ({ logApiRequest: jest.fn() }));

const prisma = require("@/prisma/prisma-client").default;
const { getServerSession } = require("next-auth");

describe("POST /partners/account", () => {
  afterAll(async () => prisma.$disconnect?.());
  const bankAccount = "UA123456789012345678901234567";

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.partners_on_entities.findMany.mockResolvedValue([{ entity_id: 1 }]);
    prisma.partner_account_number.findUniqueOrThrow.mockResolvedValue({
      id: 1,
      bank_account: bankAccount,
      entities: [{ entity_id: 1, is_default: false, is_visible: true, is_deleted: false }],
    });
  });

  it("401 если нет сессии", async () => {
    getServerSession.mockResolvedValueOnce(null);

    await testApiHandler({
      appHandler: handler,
      test: async ({ fetch }) => {
        const res = await fetch({
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            partner_id: 1,
            entity_id: 1,
            bank_account: bankAccount,
            mfo: "1",
          }),
        });
        expect(res.status).toBe(401);
      },
    });
  });

  it("200 создаёт счёт", async () => {
    prisma.partner_account_number.create.mockResolvedValueOnce({ id: 1 });
    prisma.$transaction.mockImplementationOnce(async (cb: (tx: typeof prisma) => Promise<void>) => cb(prisma));

    await testApiHandler({
      appHandler: handler,
      test: async ({ fetch }) => {
        const res = await fetch({
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            partner_id: 1,
            entity_id: 1,
            bank_account: bankAccount,
            mfo: "1",
          }),
        });
        expect(res.status).toBe(200);
      },
    });
  });

  it("200 привязывает существующий счёт без сообщения", async () => {
    prisma.partner_account_number.findFirst.mockResolvedValueOnce({
      id: 2,
      entities: [],
    });
    prisma.partner_account_number.findUniqueOrThrow.mockResolvedValueOnce({
      id: 2,
      bank_account: bankAccount,
      entities: [{ entity_id: 2, is_default: false, is_visible: true, is_deleted: false }],
    });
    prisma.partners_on_entities.findMany.mockResolvedValueOnce([{ entity_id: 2 }]);
    prisma.$transaction.mockImplementationOnce(async (cb: (tx: typeof prisma) => Promise<void>) => cb(prisma));

    await testApiHandler({
      appHandler: handler,
      test: async ({ fetch }) => {
        const res = await fetch({
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            partner_id: 1,
            entity_id: 2,
            bank_account: bankAccount,
          }),
        });

        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.message).toBeUndefined();
      },
    });
  });

  it("200 возвращает сообщение если счёт уже привязан", async () => {
    prisma.partner_account_number.findFirst.mockResolvedValueOnce({
      id: 3,
      entities: [{ entity_id: 2 }],
    });
    prisma.partner_account_number.findUniqueOrThrow.mockResolvedValueOnce({
      id: 3,
      bank_account: bankAccount,
      entities: [{ entity_id: 2, is_default: false, is_visible: true, is_deleted: false }],
    });
    prisma.partners_on_entities.findMany.mockResolvedValueOnce([{ entity_id: 2 }]);
    prisma.$transaction.mockImplementationOnce(async (cb: (tx: typeof prisma) => Promise<void>) => cb(prisma));

    await testApiHandler({
      appHandler: handler,
      test: async ({ fetch }) => {
        const res = await fetch({
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            partner_id: 1,
            entity_id: 2,
            bank_account: bankAccount,
          }),
        });

        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.message).toBe("Счёт уже был привязан к части юрлиц.");
      },
    });
  });

  it("403 для manager при попытке привязать счёт к недоступному дополнительному юрлицу", async () => {
    getServerSession.mockResolvedValueOnce({ user: { id: 7, role: Roles.MANAGER } });
    prisma.user.findUnique.mockResolvedValueOnce({
      users_entities: [{ entity_id: 1 }],
      users_partners: [{ entity_id: 1 }],
    });

    await testApiHandler({
      appHandler: handler,
      test: async ({ fetch }) => {
        const res = await fetch({
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            partner_id: 1,
            entity_id: 1,
            additional_entity_ids: [2],
            bank_account: bankAccount,
          }),
        });

        expect(res.status).toBe(403);
      },
    });
  });
});

describe("PATCH /partners/account", () => {
  const updatedAccount = "UA987654321098765432109876543";
  const sourceId = 1;
  const targetId = 3;
  const entityId = 2;
  const link = { entity_id: entityId, is_deleted: false, is_visible: true, is_default: false };
  const source = {
    id: sourceId,
    partner_id: 10,
    bank_account: "UA987654321098765432109876540",
    entities: [link],
    _count: { documents: 0 },
  };
  const patchRequest = {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ partner_account_number_id: sourceId, entity_id: entityId, bank_account: updatedAccount }),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation((callback: (tx: typeof prisma) => Promise<unknown>) => callback(prisma));
    prisma.partner_account_number.findUnique.mockResolvedValue(source);
    prisma.partner_account_number.findFirst.mockResolvedValue(null);
    prisma.partner_account_number.update.mockResolvedValue({ id: 1, bank_account: updatedAccount });
    prisma.partner_account_number.findUniqueOrThrow.mockResolvedValue({ id: targetId, bank_account: updatedAccount });
  });

  it("allows an account with documents that have no paid rows", async () => {
    await testApiHandler({
      appHandler: handler,
      test: async ({ fetch }) => {
        const res = await fetch(patchRequest);

        expect(res.status).toBe(200);
      },
    });

    expect(prisma.partner_account_number.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 1 }, data: expect.objectContaining({ bank_account: updatedAccount }) }),
    );
  });

  it("rejects an account with a partially paid document", async () => {
    prisma.partner_account_number.findUnique.mockResolvedValue({ ...source, _count: { documents: 1 } });

    await testApiHandler({
      appHandler: handler,
      test: async ({ fetch }) => {
        const res = await fetch(patchRequest);

        expect(res.status).toBe(409);
        await expect(res.json()).resolves.toMatchObject({
          code: "PAID_DOCUMENTS",
          message: "Нельзя редактировать счёт с оплаченными документами",
        });
      },
    });

    expect(prisma.partner_account_number.update).not.toHaveBeenCalled();
    expect(prisma.partner_account_numbers_on_entities.upsert).not.toHaveBeenCalled();
    expect(prisma.documents.updateMany).not.toHaveBeenCalled();
  });

  it("does not block editing for soft-deleted documents or paid rows", async () => {
    await testApiHandler({
      appHandler: handler,
      test: async ({ fetch }) => {
        const res = await fetch(patchRequest);

        expect(res.status).toBe(200);
      },
    });

    expect(prisma.partner_account_number.findUnique).toHaveBeenCalledWith({
      where: { id: sourceId },
      include: expect.objectContaining({
        _count: {
          select: {
            documents: { where: { is_deleted: false, spec_doc: { some: { is_deleted: false, is_paid: true } } } },
          },
        },
      }),
    });
  });

  it("reuses an IBAN from another entity for the unpaid documents and templates of this entity", async () => {
    const sourceLink = { ...link, is_default: true };
    prisma.partner_account_number.findUnique.mockResolvedValue({ ...source, entities: [sourceLink] });
    prisma.partner_account_number.findFirst.mockResolvedValue({
      id: targetId,
      bank_account: updatedAccount,
      entities: [],
    });
    const targetLink = { partner_account_number_id: targetId, ...sourceLink };
    prisma.partner_account_number.findUniqueOrThrow.mockResolvedValue({
      id: targetId,
      bank_account: updatedAccount,
      entities: [targetLink],
      _count: { documents: 1 },
    });

    await testApiHandler({
      appHandler: handler,
      test: async ({ fetch }) => {
        const res = await fetch(patchRequest);
        expect(res.status).toBe(200);
        await expect(res.json()).resolves.toMatchObject({
          success: true,
          updated: { id: targetId, bank_account: updatedAccount, entities: [targetLink], _count: { documents: 1 } },
        });
      },
    });

    expect(prisma.partner_account_number.findFirst).toHaveBeenCalledWith({
      where: { partner_id: source.partner_id, bank_account: updatedAccount, NOT: { id: sourceId } },
      select: expect.objectContaining({ entities: { where: { entity_id: entityId } } }),
    });
    expect(prisma.partner_account_numbers_on_entities.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { entity_id_partner_account_number_id: { entity_id: entityId, partner_account_number_id: targetId } },
        create: expect.objectContaining({ entity_id: entityId, partner_account_number_id: targetId, is_default: true }),
      }),
    );
    const moveReferences = {
      where: {
        entity_id: entityId,
        partner_id: source.partner_id,
        partner_account_number_id: sourceId,
        is_deleted: false,
      },
      data: { partner_account_number_id: targetId },
    };
    expect(prisma.documents.updateMany).toHaveBeenCalledWith(moveReferences);
    expect(prisma.template.updateMany).toHaveBeenCalledWith(moveReferences);
    expect(prisma.partner_account_numbers_on_entities.delete).toHaveBeenCalledWith({
      where: { entity_id_partner_account_number_id: { entity_id: entityId, partner_account_number_id: sourceId } },
    });
  });

  it.each([
    { is_deleted: true, expectedDefault: false },
    { is_deleted: false, expectedDefault: true },
  ])("merges target link flags when is_deleted=$is_deleted", async ({ is_deleted, expectedDefault }) => {
    prisma.partner_account_number.findFirst.mockResolvedValue({
      id: targetId,
      bank_account: updatedAccount,
      entities: [{ entity_id: entityId, is_deleted, is_visible: false, is_default: true }],
    });
    await testApiHandler({
      appHandler: handler,
      test: async ({ fetch }) => {
        expect((await fetch(patchRequest)).status).toBe(200);
      },
    });

    expect(prisma.partner_account_numbers_on_entities.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { is_deleted: false, is_default: expectedDefault, is_visible: true } }),
    );
  });

  it("rejects the edit for a manager without access to the selected entity or partner", async () => {
    getServerSession.mockResolvedValueOnce({ user: { id: 7, role: Roles.MANAGER } });
    prisma.user.count.mockResolvedValue(0);
    await testApiHandler({
      appHandler: handler,
      test: async ({ fetch }) => {
        expect((await fetch(patchRequest)).status).toBe(403);
      },
    });
    expect(prisma.partner_account_number.update).not.toHaveBeenCalled();
    expect(prisma.partner_account_numbers_on_entities.upsert).not.toHaveBeenCalled();
  });
});
