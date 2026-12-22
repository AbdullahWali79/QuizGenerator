# Machine Learning & Analytics — Sample Quiz Answer Key & QA Test Plan

## 1. Sample Excel File to Upload
- **File**: `docs/samples/ml-analytics-quiz-15q.xlsx`
- **Type**: Multiple Choice (`Multiple choice` selected in **Create a new quiz**)
- **Total Questions in Bank**: **15**

### Complete Answer Key (Cheat Sheet for Accurate Scoring Checks)

| # | Question | Correct Letter | Correct Option Text | Deliberate Wrong Option to Pick in Tests |
| --- | --- | --- | --- | --- |
| 1 | Which evaluation metric represents the harmonic mean of Precision and Recall? | **B** | `F1-Score` | `Accuracy` |
| 2 | In linear regression, adding an L1 penalty term to the loss function is known as: | **B** | `Lasso Regression` | `Ridge Regression` |
| 3 | What problem occurs when a machine learning model performs very well on training data but poorly on unseen test data? | **C** | `Overfitting` | `Underfitting` |
| 4 | Which algorithm is an unsupervised clustering technique that partitions data into K distinct centroids? | **B** | `K-Means` | `Random Forest` |
| 5 | In Principal Component Analysis (PCA), the first principal component captures: | **C** | `The direction of maximum variance in the data` | `Only categorical features` |
| 6 | Which loss function is most commonly used for binary classification with logistic regression? | **C** | `Binary Cross-Entropy (Log Loss)` | `Mean Absolute Error` |
| 7 | In SQL and data analytics, which clause filters grouped rows AFTER an aggregate function is computed? | **C** | `HAVING` | `WHERE` |
| 8 | When class labels are heavily imbalanced (e.g., 99% negative, 1% fraud), why is Accuracy misleading? | **B** | `A model predicting all negatives still achieves 99% accuracy while missing all fraud cases` | `Accuracy only measures recall` |
| 9 | Which ensemble method builds decision trees sequentially, where each tree corrects errors of the previous trees? | **B** | `Gradient Boosting` | `Bagging` |
| 10 | What does a p-value less than 0.05 typically indicate in A/B hypothesis testing (at alpha = 0.05)? | **B** | `Reject the null hypothesis; the observed difference is statistically significant` | `The sample size is too small to test` |
| 11 | Which data preprocessing technique scales numeric features to have a mean of 0 and a standard deviation of 1? | **C** | `Z-Score Standardization` | `Min-Max Normalization` |
| 12 | In k-fold cross-validation with k = 5 on 1,000 samples, how many samples are in each validation fold? | **B** | `200` | `500` |
| 13 | Which chart type is best suited for visualizing the relationship and correlation between two continuous variables? | **B** | `Scatter Plot` | `Pie Chart` |
| 14 | What is the primary purpose of a validation set (separate from the final test set) during model development? | **B** | `To tune hyperparameters and select models without leaking test-set information` | `To encrypt sensitive features` |
| 15 | In a confusion matrix, predicting Positive when the actual class is Negative is called a: | **C** | `False Positive (FP — Type I Error)` | `True Positive (TP)` |

---

## 2. Step-by-Step End-to-End QA Test Cases

> **Tip for testing Admin + Student together**: Keep your **Admin / Super Admin** account open in a normal browser window, and open the copied `/quiz/<id>` link in an **Incognito / Private window** (or a second browser like Edge/Firefox) signed into a **Student** Google account.

---

### **TC-01: Question Bank Sampling Validation & Setup (Step 3)**
1. Sign in as an **Admin** (if signing in as Super Admin first, add an Admin Gmail on `/super` or sign in with that Admin account on `/admin`).
2. Under **Create a new quiz**:
   - **Quiz type**: `Multiple choice`
   - **Quiz title**: `ML & Analytics — Mid-Term (Free Nav)`
   - **Duration (minutes)**: `15`
   - **Question Time (Seconds)**: `0`
   - **Questions per Student**: Enter `20` first (intentionally higher than the 15-question bank).
   - **Excel file (`.xlsx`)**: Choose `docs/samples/ml-analytics-quiz-15q.xlsx` and click **Create quiz**.
3. **Expected Result (Validation)**: Toast error appears: `"Questions per student cannot exceed the 15 questions in the bank"`.
4. Change **Questions per Student** to **`5`** and click **Create quiz**.
5. **Expected Result**:
   - Toast says `"Quiz created with 15 questions"`.
   - Quiz card displays **`5 of 15 questions · 15 min`**.
6. Click **Start quiz** (badge turns **Live**) and click **Copy link**.

---

### **TC-02: Flexible Timer = 0, Free Previous/Next Navigation & Answer Editing (Step 4A)**
1. Open the copied quiz link in an **Incognito window** and sign in with a Student Google account.
2. Verify the start card shows **`5 questions · 15 minutes · Free navigation`**.
3. Enter **Name** (`Ali Khan`) and **Roll number** (`ML-101`), then click **Start quiz** (enters Fullscreen Focus Mode).
4. **Verify**:
   - Sticky top bar shows the **Total Quiz Duration countdown** (`14:59` ticking down).
   - Question card shows **`Question 1 of 5`** and **`No per-question time limit`** (no `60s` per-question timer).
   - **Previous** button is **disabled** on Question 1; **Next** button is **enabled**.
5. On **Question 1**, deliberately pick the **Wrong Option** from the cheat sheet above, then click **Next**.
6. On **Question 2**, pick the **Correct Option**, then click **Previous** to go back to **Question 1**.
7. **Verify**: Your previous wrong selection on Question 1 is still checked. Change it to the **Correct Option** from the cheat sheet, then click **Next** twice to reach **Question 3**.
8. On **Question 3**, deliberately pick the **Wrong Option**. Leave **Questions 4 and 5** completely untouched!

---

### **TC-03: Early Quiz Submission & 3-Way Result Breakdown Accuracy (Step 2)**
Continuing directly from **Question 3** in **TC-02** (you have answered 3 questions: Q1 = Correct, Q2 = Correct, Q3 = Wrong; Q4 & Q5 = Unanswered):
1. Click **Submit quiz** while still on Question 3.
2. **Verify Confirmation Modal**:
   - Modal asks **`Submit quiz?`** and states: **`You have answered 3 of 5 questions. 2 will be counted as skipped.`**
   - Click **Keep working** → verify modal closes and you are still on Question 3 without submitting.
   - Click **Submit quiz** again → click **Yes, submit quiz**.
3. **Verify Location 1 — Student Final Result Screen**:
   - **Total questions**: `5`
   - **Attempted**: `3`
   - **Correct**: `2`
   - **Wrong**: `1`
   - **Skipped**: `2`
   - **Final score**: `2 / 5`
   - *(Notice `Correct (2) + Wrong (1) + Skipped (2) = Total (5)`.)*
4. **Verify Location 2 — Admin Results Table**:
   - Switch to the Admin window → click **Results / Retakes** on the quiz.
   - Verify the row for `Ali Khan (ML-101)` shows:
     - **Attempted**: `3` | **Correct**: `2` | **Wrong**: `1` | **Skipped**: `2` | **Score**: `2 / 5` | **Grade**: `D`
5. **Verify Location 3 — Downloadable PDF Report**:
   - Click **Download complete PDF** and open `result-ml-analytics-mid-term-free-nav-.pdf`.
   - Verify the summary header states `Total questions: 5` and the table row for `Ali Khan` shows `Attempted: 3`, `Correct: 2`, `Wrong: 1`, `Skipped: 2`, `Score: 2 / 5`, `Grade: D`.
6. *(Optional Second Student Check for Random Sampling)*: Open the same quiz link with a **second** Google account — verify they also receive 5 questions, randomly sampled from the 15-question bank in a different selection/order!

---

### **TC-04: Auto-Save Progress & Resume After Refresh / Interruption (Step 1 + Security)**
1. Create (or use a second student account on) a quiz with **Questions per Student = `5`** and **Question Time = `0`** (or `60`).
2. Start the quiz as a student:
   - Answer **Question 1** and **Question 2**, then advance to **Question 3**.
3. Simulate a **Page Refresh / Interruption** (press `F5` or `Esc`).
4. **Verify Security & Retake Lock**:
   - Focus Mode immediately closes the quiz (with warning beep on `Esc`/tab switch) and logs a focus violation in Admin **Results / Retakes**.
   - Reloading the page keeps the screen locked on **`Quiz closed`** — the student **cannot** bypass the lock without approval.
5. Click **Request retake** as the student → in the Admin window under **Results / Retakes**, click **Approve**.
6. Back in the Student window, click **Start approved retake**.
7. **Verify Auto-Save Restoration**:
   - Toast says **`Your previous progress was restored`**.
   - The quiz opens directly on **Question 3 of 5** (does NOT reset to Question 1!).
   - Click **Previous** (if `Question Time = 0`) or submit: your answers (and any justification text) from **Question 1** and **Question 2** are still intact and scored accurately!

---

### **TC-05: Strict Per-Question Countdown Timer > 0 &Mandatory Justifications (Step 4B)**
1. As Admin, create a second quiz using `ml-analytics-quiz-15q.xlsx`:
   - **Title**: `ML & Analytics — Strict Timed + Justifications`
   - **Require justification for each answer**: **ON**
   - **Duration (minutes)**: `10`
   - **Question Time (Seconds)**: `20`
   - **Questions per Student**: `3`
   - Click **Create quiz** → **Start quiz** → **Copy link**.
2. Open as a student and start the quiz:
   - **Verify**: No **Previous** button exists; helper text says *"You cannot go back to a previous question."*
   - **Verify**: Per-question timer counts down from **`20s`** (turning red at `10s`).
   - **Verify**: **Next question** is disabled until you BOTH select an option AND type a written justification.
3. On **Question 1**: Select the **Correct Option**, type `"Harmonic mean balances precision and recall."`, and click **Next question**.
4. On **Question 2**: Select an option, **do NOT type a justification**, and either:
   - Let the `20s` countdown hit `0s` (it automatically advances to Question 3 and drops the unjustified selection as unanswered), **OR**
   - Click **Submit quiz** early (the confirmation modal warns: **`1 selected answer has no written reason and will be counted as unanswered`**).
5. Submit and verify:
   - **Question 1** counts as **Attempted (1)** & **Correct (1)**, and its written justification appears in Admin **Results → Student justifications** and Page 3 of the **PDF Report**.
   - **Question 2** (missing justification) is properly counted under **Skipped**, never credited as attempted or correct.
