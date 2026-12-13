# 4. Tenant onboarding and the workflow engine

## 4.1 End-to-end flow

```mermaid
sequenceDiagram
    actor Org as Organization admin
    actor PA as Platform admin
    participant SPA
    participant T as Tenant svc
    participant W as Workflow svc
    participant I as Identity svc
    participant P as Product svc

    Org->>SPA: Registration wizard (4 steps)
    SPA->>T: POST /registrations
    T-->>Org: email with verification link (logged in the prototype)
    Org->>T: POST /registrations/verify
    T--)W: TenantRegistrationSubmitted
    W->>W: start "tenant-registration-approval" instance (stage: Under review, role PlatformAdmin)
    PA->>W: POST /instances/{id}/approve
    W--)T: TenantRegistrationApproved
    T->>T: create Tenant (Provisioning) + TenantConfiguration + TenantSubscription
    T--)I: TenantProvisioningCompleted (admin email + password hash, plan limits)
    I->>I: create User + TenantUser(TenantAdmin)
    I--)T: TenantAdminAssociated
    T->>T: Tenant = Active, registration = Completed, send activation email
    T--)I: TenantActivated
    T--)P: TenantActivated (plan limits and features)
    Org->>I: sign in → token with tenant_id
```

Rejection: `POST /instances/{id}/reject` with a reason → `TenantRegistrationRejected` → registration `Rejected` with the reason visible on the status page, and an email is sent.

Registration statuses: `PendingEmailVerification → UnderReview → Approved (provisioning) → Completed`, or `Rejected`.

Security notes:
* The verification token is random (256 bits), stored only as a SHA-256 hash, and expires after 24 h.
* The administrator password is hashed at registration (ASP.NET Core `PasswordHasher`, PBKDF2). Only the hash travels in the provisioning event.
* In dev/test, `Dev:ExposeVerificationToken=true` returns the token in the API response so the UI and tests can verify without a mailbox. The production parameters force it off.

## 4.2 Workflow engine

The engine (`Workflow/Application/Engine.cs`) is data-driven:

* **WorkflowDefinition**: code, name, version.
* **WorkflowStage**: name, order, `AssignedRole`, `IsInitial`, `IsTerminal`, `Outcome` (Approved/Rejected).
* **WorkflowTransition**: `FromStage --action--> ToStage`.
* **WorkflowInstance**: the definition applied to a subject (`SubjectType`, `SubjectId`), with its current stage and status.
* **WorkflowApproval**: one history row per action (start, approve, reject, …).

Rules enforced:
* Only the role assigned to the current stage can act (role-based assignment). Everyone else gets 403.
* Only transitions defined from the current stage are allowed. Completed instances are immutable.
* Rejection requires a reason.
* One instance per subject (unique index), which also makes `TenantRegistrationSubmitted` idempotent.
* Instances are tenant-scoped: `Guid.Empty` is used for platform workflows, which tenants can never see.

Seeded definitions:
* `tenant-registration-approval`: Under review (PlatformAdmin) → Approved | Rejected. Started only by the system.
* `generic-approval`: Under review (TenantAdmin) → Approved | Rejected. Tenants can start it for their own items (`POST /api/workflow/instances`).

Platform admins can add definitions as JSON (`POST /api/workflow/definitions`). The definition is validated: one initial stage, at least one terminal stage, unique stage names, valid transitions. No visual designer is included, by design.

Adding a new workflow-driven feature takes three steps: seed or post a definition, start an instance from your service, and react to completion. For registrations, the reaction is `WorkflowEngine.PublishCompletion`. A generic `WorkflowCompleted` event would be the next step if more subjects appear.
