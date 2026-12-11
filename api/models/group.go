package models

import (
	"time"

	"go.laravel.com/date"
)

// Group is a shared space (trip, flat, couple...) whose members split expenses.
type Group struct {
	ID            int64     `json:"id"`
	Name          string    `json:"name"`
	Emoji         *string   `json:"emoji"`
	SimplifyDebts bool      `json:"simplify_debts"`
	CreatedBy     *int64    `json:"-"`
	CreatedAt     time.Time `json:"created_at"`
	UpdatedAt     time.Time `json:"updated_at"`
}

func (Group) TableName() string { return "groups" }

// Member roles.
const (
	RoleOwner  = "owner"
	RoleMember = "member"
)

// GroupMember is someone in a group, known by email. UserID is nil until they join.
type GroupMember struct {
	ID        int64     `json:"id"`
	GroupID   int64     `json:"-"`
	UserID    *int64    `json:"-"`
	Email     string    `json:"email"`
	Name      string    `json:"name"`
	Role      string    `json:"role"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

func (GroupMember) TableName() string { return "group_members" }

// Split types for a GroupExpense.
const (
	SplitEqual   = "equal"
	SplitExact   = "exact"
	SplitPercent = "percent"
	SplitShares  = "shares"
)

type GroupExpense struct {
	ID          int64      `json:"id"`
	GroupID     int64      `json:"-"`
	Description string     `json:"description"`
	AmountPaise int64      `json:"amount_paise"`
	ExpenseDate date.Date  `json:"expense_date"`
	Note        *string    `json:"note"`
	SplitType   string     `json:"split_type"`
	CreatedBy   *int64     `json:"-"`
	UpdatedBy   *int64     `json:"-"`
	CreatedAt   time.Time  `json:"created_at"`
	UpdatedAt   time.Time  `json:"updated_at"`
	DeletedAt   *time.Time `json:"deleted_at"`

	Splits []GroupSplit `json:"splits" db:"-"`
}

func (GroupExpense) TableName() string { return "group_expenses" }

// GroupSplit is one member's part of an expense: what they paid and what they owe.
type GroupSplit struct {
	ID         int64     `json:"-"`
	ExpenseID  int64     `json:"-"`
	MemberID   int64     `json:"member_id"`
	PaidPaise  int64     `json:"paid_paise"`
	OwedPaise  int64     `json:"owed_paise"`
	ShareValue int64     `json:"share_value"`
	CreatedAt  time.Time `json:"-"`
	UpdatedAt  time.Time `json:"-"`
}

func (GroupSplit) TableName() string { return "group_expense_splits" }

// GroupSettlement records a payment from one member to another ("settle up").
type GroupSettlement struct {
	ID           int64      `json:"id"`
	GroupID      int64      `json:"-"`
	FromMemberID int64      `json:"from_member_id"`
	ToMemberID   int64      `json:"to_member_id"`
	AmountPaise  int64      `json:"amount_paise"`
	SettledOn    date.Date  `json:"settled_on"`
	Note         *string    `json:"note"`
	CreatedBy    *int64     `json:"-"`
	CreatedAt    time.Time  `json:"created_at"`
	UpdatedAt    time.Time  `json:"updated_at"`
	DeletedAt    *time.Time `json:"deleted_at"`
}

func (GroupSettlement) TableName() string { return "group_settlements" }

// GroupActivity is one line of a group's history ("Rahul added Dinner, ₹2,400").
type GroupActivity struct {
	ID        int64     `json:"id"`
	GroupID   int64     `json:"-"`
	UserID    *int64    `json:"-"`
	Kind      string    `json:"kind"`
	SubjectID *int64    `json:"subject_id"`
	Summary   string    `json:"summary"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"-"`
}

func (GroupActivity) TableName() string { return "group_activities" }
