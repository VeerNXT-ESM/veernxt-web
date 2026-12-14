import React, { useEffect, useState } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { RefreshCw, Lock, Crown, PlayCircle } from 'lucide-react';
import { getEffectiveTier, canTakeQuiz, isTesterModeActive } from '../lib/subscriptionAccess';
import { awardPoints } from '../lib/awardPoints';
import { QuizSetup } from './quiz/QuizSetup';
import { QuizView } from './quiz/QuizView';
import { QuizResults } from './quiz/QuizResults';
import { BLOCKING_FLAGS_FILTER } from '../lib/quizQuality';

const MAX_QUIZ_QUESTIONS = 6;

const InteractiveQuiz = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [quiz, setQuiz] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [effectiveTier, setEffectiveTier] = useState(() => isTesterModeActive() ? 'TESTER' : 'FREE');
  const [freeQuizUsed, setFreeQuizUsed] = useState(false);
  const [isFreeAttempt, setIsFreeAttempt] = useState(false);

  // Quiz Engine State
  const [quizPhase, setQuizPhase] = useState('setup'); // 'setup' | 'active' | 'results'
  const [activeQuiz, setActiveQuiz] = useState(null);
  const [savedQuiz, setSavedQuiz] = useState(null);
  const [userAttempts, setUserAttempts] = useState([]);
  const [loadingAttempts, setLoadingAttempts] = useState(false);

  // Load Quiz & Check Permissions
  useEffect(() => {
    const fetchQuiz = async () => {
      try {
        let tier = isTesterModeActive() ? 'TESTER' : 'FREE';
        let quizUsed = false;

        try {
          const { data: { session } } = await supabase.auth.getSession();
          if (session?.user) {
            const { data: profile } = await supabase
              .from('user_profiles')
              .select('subscription_tier, subscription_expires_at, free_quiz_used')
              .eq('id', session.user.id)
              .maybeSingle();
            if (profile) {
              tier = isTesterModeActive() ? 'TESTER' : getEffectiveTier(profile.subscription_tier, profile.subscription_expires_at);
              setEffectiveTier(tier);
              quizUsed = isTesterModeActive() ? false : !!profile.free_quiz_used;
              setFreeQuizUsed(quizUsed);
            }
          }
        } catch (err) {
          console.error('Error fetching subscription tier:', err);
        }

        let quizData = null;
        if (id) {
          const quizDataRes = await supabase.from('quizzes').select('*').eq('id', id).maybeSingle();
          quizData = quizDataRes?.data || null;
        }

        // If not found (e.g. non-UUID fallback string), attempt to fetch a general mock test from catalog
        if (!quizData) {
          const { data: fallbackList } = await supabase
            .from('quizzes')
            .select('*')
            .eq('category', 'Mock Test')
            .limit(1);
          if (fallbackList && fallbackList.length > 0) {
            quizData = fallbackList[0];
          }
        }

        if (!quizData) {
          setLoading(false);
          return;
        }

        const quizAccess = canTakeQuiz(tier, quizUsed);
        if (!quizAccess.allowed) {
          setQuiz(quizData);
          setLoading(false);
          return;
        }

        setIsFreeAttempt(!!quizAccess.isFreeAttempt);

        // Skip questions the content team still has to fix (wrong/missing key, broken options, duplicates...)
        const { data: questionsData } = await supabase
          .from('questions')
          .select('*')
          .eq('quiz_id', quizData.id)
          .not('review_flags', 'ov', BLOCKING_FLAGS_FILTER)
          .not('correct_answer', 'is', null)
          .order('question_number');
        
        // Clean options and extract dynamic explanations
        const parsedQuestions = (questionsData || []).map(q => {
          let dynamicExplanation = null;
          const cleanOptions = {};
          if (q.options) {
            Object.entries(q.options).forEach(([k, v]) => {
              if (typeof v === 'string') {
                const markerRegex = /(?:<[^>]+>|\s)*(?:(?:✓|✔|&#10003;|&#10004;|&check;)?\s*Correct(?:\s*Answer:?)?|Answer:|💡\s*Explanation:|Explanation:)/i;
                const fullMatchIdx = v.search(markerRegex);
                if (fullMatchIdx !== -1 && fullMatchIdx > 0) {
                  cleanOptions[k] = v.substring(0, fullMatchIdx);
                  const extra = v.substring(fullMatchIdx).replace(/^(?:<[^>]+>|\s)*/i, '');
                  if (!dynamicExplanation) dynamicExplanation = extra;
                } else {
                  cleanOptions[k] = v;
                }
              } else {
                cleanOptions[k] = v;
              }
            });
          }
          return {
            ...q,
            options: cleanOptions,
            explanation: q.explanation || dynamicExplanation
          };
        });

        // Sample a subset of questions for the session -- except full mock tests, whose whole point is the
        // complete paper (a 160-question paper was being cut to 6). QuizSetup still lets the user pick a count.
        const sampled = quizData.category !== 'Mock Test' && parsedQuestions.length > MAX_QUIZ_QUESTIONS
          ? [...parsedQuestions]
              .sort(() => Math.random() - 0.5)
              .slice(0, MAX_QUIZ_QUESTIONS)
              .sort((a, b) => a.question_number - b.question_number)
          : parsedQuestions;

        // Map Supabase questions to QuizMaster Model
        const mappedQuestions = sampled.map(q => {
          const optionKeys = Object.keys(q.options).sort();
          const optionsArray = optionKeys.map(k => q.options[k]);
          const correctIndex = optionKeys.indexOf(q.correct_answer);

          return {
            id: q.id,
            category: quizData.subject || 'general_knowledge',
            difficulty: q.difficulty || 'medium',
            question: q.question_text,
            options: optionsArray,
            correctIndex: correctIndex !== -1 ? correctIndex : 0,
            explanation: q.explanation || '',
            originalKeys: optionKeys // to map selected index back to A, B, C, D
          };
        });

        setQuiz(quizData);
        setQuestions(mappedQuestions);

        // Fetch user's previous attempt history for this quiz
        try {
          const { data: { session: currentSession } } = await supabase.auth.getSession();
          if (currentSession?.user) {
            setLoadingAttempts(true);
            const targetIds = [id, quizData.id].filter(Boolean);
            const { data: pastAttempts, error: attemptsErr } = await supabase
              .from('quiz_attempts')
              .select('*')
              .eq('user_id', currentSession.user.id)
              .in('quiz_id', targetIds)
              .order('completed_at', { ascending: false });

            if (!attemptsErr && pastAttempts) {
              setUserAttempts(pastAttempts);
            }
          }
        } catch (attErr) {
          console.warn('Error fetching quiz attempt history:', attErr);
        } finally {
          setLoadingAttempts(false);
        }

        // Check if there is an in-progress saved session in localStorage
        const localSaved = localStorage.getItem('active_quiz_' + id);
        if (localSaved) {
          try {
            const parsedSaved = JSON.parse(localSaved);
            if (parsedSaved && !parsedSaved.isFinished) {
              setSavedQuiz(parsedSaved);
            }
          } catch (e) {
            console.error('Error loading saved quiz session:', e);
          }
        }

      } catch (err) {
        console.error('Error fetching quiz:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchQuiz();
  }, [id]);

  // Handler: Start a new quiz session
  const handleStartQuiz = (config) => {
    // Honour the question count picked in QuizSetup: random subset, kept in paper order.
    const count = Number(config.questionCount);
    const sessionQuestions = count > 0 && count < questions.length
      ? [...questions].sort(() => Math.random() - 0.5).slice(0, count).sort((a, b) => questions.indexOf(a) - questions.indexOf(b))
      : questions;
    const totalDuration = config.totalDurationSeconds || (sessionQuestions.length * 60);
    const newQuizState = {
      id: 'quiz-' + Date.now(),
      quizId: id || quiz?.id,
      startedAt: Date.now(),
      quizTitle: quiz?.title || 'Full Mock Test 01',
      config: {
        ...config,
        mode: 'exam',
        totalDurationSeconds: totalDuration
      },
      questions: sessionQuestions,
      currentIndex: 0,
      answers: {},
      score: 0,
      currentStreak: 0,
      maxStreak: 0,
      bookmarkedIds: [],
      isFinished: false,
      timeRemaining: totalDuration
    };

    setActiveQuiz(newQuizState);
    localStorage.setItem('active_quiz_' + id, JSON.stringify(newQuizState));
    setQuizPhase('active');
  };

  // Handler: Update User Answers and progress to next question
  const handleUpdateAnswer = (newAnswer, nextIndex, newScore, newStreak, newMaxStreak, remainingTime) => {
    setActiveQuiz(prev => {
      if (!prev) return prev;
      
      const updatedAnswers = { ...prev.answers };
      if (newAnswer) {
        if (newAnswer.selectedIndex === null || newAnswer.selectedIndex === undefined) {
          delete updatedAnswers[newAnswer.questionId];
        } else {
          updatedAnswers[newAnswer.questionId] = newAnswer;
        }
      }

      const updated = {
        ...prev,
        currentIndex: nextIndex !== undefined ? nextIndex : prev.currentIndex,
        answers: updatedAnswers,
        score: newScore !== undefined ? newScore : prev.score,
        currentStreak: newStreak || 0,
        maxStreak: newMaxStreak || 0,
        timeRemaining: typeof remainingTime === 'number' ? remainingTime : prev.timeRemaining
      };

      localStorage.setItem('active_quiz_' + id, JSON.stringify(updated));
      return updated;
    });
  };

  // Handler: Bookmark toggle
  const handleToggleBookmark = (questionId) => {
    setActiveQuiz(prev => {
      if (!prev) return prev;
      const isBookmarked = prev.bookmarkedIds.includes(questionId);
      const updatedBookmarks = isBookmarked
        ? prev.bookmarkedIds.filter(bid => bid !== questionId)
        : [...prev.bookmarkedIds, questionId];
      
      const updated = { ...prev, bookmarkedIds: updatedBookmarks };
      localStorage.setItem('active_quiz_' + id, JSON.stringify(updated));
      return updated;
    });
  };

  // Handler: Resume Saved Session
  const handleResumeSavedQuiz = () => {
    if (savedQuiz) {
      setActiveQuiz({
        ...savedQuiz,
        quizTitle: savedQuiz.quizTitle || quiz?.title || 'Full Mock Test 01'
      });
      setQuizPhase('active');
    }
  };

  // Handler: Discard Saved Session
  const handleDiscardSavedQuiz = () => {
    localStorage.removeItem('active_quiz_' + id);
    setSavedQuiz(null);
  };

  // Handler: View full score & analysis for a past attempt
  const handleViewAttemptDetails = (attempt) => {
    if (!attempt) return;

    const reconstructedAnswers = {};
    const totalQs = attempt.total_questions || questions.length;
    const sessionQuestions = questions.slice(0, totalQs);

    sessionQuestions.forEach(q => {
      const chosenKey = attempt.answers?.[q.id];
      if (chosenKey && chosenKey !== 'N/A' && chosenKey !== undefined) {
        const optionKeys = q.originalKeys || ['A', 'B', 'C', 'D'];
        const idx = optionKeys.indexOf(chosenKey);
        if (idx !== -1) {
          reconstructedAnswers[q.id] = {
            questionId: q.id,
            selectedIndex: idx,
            isCorrect: idx === q.correctIndex
          };
        }
      }
    });

    const correctCount = attempt.correct_answers || 0;
    const answeredCount = attempt.answered_questions || Object.keys(reconstructedAnswers).length;
    const wrongCount = attempt.wrong_answers !== undefined && attempt.wrong_answers !== null
      ? attempt.wrong_answers
      : Math.max(0, answeredCount - correctCount);
    const unattemptedCount = attempt.skipped_questions !== undefined && attempt.skipped_questions !== null
      ? attempt.skipped_questions
      : Math.max(0, totalQs - (correctCount + wrongCount));

    const rawMarks = (correctCount * 2) - (wrongCount * 0.5);
    const maxMarks = totalQs * 2;
    const marksObtained = Math.max(0, rawMarks);
    const scorePercent = attempt.score_percent !== undefined
      ? Number(attempt.score_percent)
      : (maxMarks > 0 ? (marksObtained / maxMarks) * 100 : 0);

    const timeSpent = attempt.time_taken_seconds || (totalQs * 35);
    const totalDuration = totalQs * 60;

    const historicalState = {
      id: attempt.id,
      quizId: attempt.quiz_id || id || quiz?.id,
      quizTitle: attempt.quiz_title || quiz?.title || 'Full Mock Test 01',
      isFinished: true,
      isHistoricalReview: true,
      completedAt: attempt.completed_at || attempt.created_at,
      config: {
        mode: 'exam',
        language: 'en',
        totalDurationSeconds: totalDuration,
        questionCount: totalQs
      },
      questions: sessionQuestions,
      currentIndex: 0,
      answers: reconstructedAnswers,
      score: marksObtained,
      timeRemaining: Math.max(0, totalDuration - timeSpent),
      markingStats: {
        correctCount,
        wrongCount,
        unattemptedCount,
        marksObtained,
        totalPossibleMarks: maxMarks,
        scorePercent
      }
    };

    setActiveQuiz(historicalState);
    setQuizPhase('results');
  };

  // Handler: Complete Assessment & Sync with Supabase
  const handleFinishQuiz = async () => {
    if (!activeQuiz) return;

    const sessionQs = activeQuiz.questions || questions; // the subset actually played (QuizSetup count)
    const answersList = Object.values(activeQuiz.answers).filter(a => a.selectedIndex !== null && a.selectedIndex !== undefined);
    const correctCount = answersList.filter(a => a.isCorrect).length;
    const wrongCount = answersList.filter(a => !a.isCorrect).length;
    const unattemptedCount = sessionQs.length - (correctCount + wrongCount);

    // Negative marking scheme: +2 for correct, -0.50 for wrong
    const rawMarks = (correctCount * 2) - (wrongCount * 0.5);
    const totalPossibleMarks = sessionQs.length * 2;
    const marksObtained = Math.max(0, rawMarks);
    const scorePercent = totalPossibleMarks > 0 ? (marksObtained / totalPossibleMarks) * 100 : 0;
    const totalDuration = activeQuiz.config?.totalDurationSeconds || (sessionQs.length * 60);
    const timeSpent = Math.max(5, totalDuration - (activeQuiz.timeRemaining || 0));

    // Build DB answer map
    const dbAnswersMap = {};
    sessionQs.forEach(q => {
      const ansObj = activeQuiz.answers[q.id];
      if (ansObj && ansObj.selectedIndex !== null && ansObj.selectedIndex !== undefined) {
        dbAnswersMap[q.id] = q.originalKeys[ansObj.selectedIndex];
      } else {
        dbAnswersMap[q.id] = 'N/A';
      }
    });

    const finalQuizState = {
      ...activeQuiz,
      quizId: id || quiz?.id || activeQuiz.quizId,
      quizTitle: activeQuiz.quizTitle || quiz?.title || 'Full Mock Test 01',
      isFinished: true,
      score: marksObtained,
      markingStats: {
        correctCount,
        wrongCount,
        unattemptedCount,
        marksObtained,
        totalPossibleMarks,
        scorePercent
      }
    };
    setActiveQuiz(finalQuizState);
    localStorage.removeItem('active_quiz_' + id);
    setSavedQuiz(null);
    setQuizPhase('results');

    // Save to Database
    const { data: { session } } = await supabase.auth.getSession();
    if (session) {
      const { data: insertedAttempt } = await supabase.from('quiz_attempts').insert({
        user_id: session.user.id,
        quiz_id: id,
        quiz_title: quiz.title,
        total_questions: sessionQs.length,
        answered_questions: answersList.length,
        correct_answers: correctCount,
        wrong_answers: wrongCount,
        skipped_questions: unattemptedCount,
        score_percent: scorePercent,
        time_taken_seconds: timeSpent,
        answers: dbAnswersMap,
        completed_at: new Date().toISOString()
      }).select().maybeSingle();

      if (insertedAttempt) {
        setUserAttempts(prev => [insertedAttempt, ...prev]);
      }

      // Write to new Learning Journey tracking table
      try {
        await supabase.from('user_quiz_attempts').insert({
          user_id: session.user.id,
          quiz_id: id,
          subject_key: quiz.subject || null,
          score_pct: scorePercent,
          questions_total: sessionQs.length,
          questions_correct: correctCount,
          attempted_at: new Date().toISOString()
        });
      } catch (e) {
        console.warn('user_quiz_attempts insert warning:', e);
      }

      awardPoints('QUIZ_COMPLETE', { refId: id, metadata: { score_percent: scorePercent } });

      if (isFreeAttempt) {
        try {
          await supabase
            .from('user_profiles')
            .update({ free_quiz_used: true })
            .eq('id', session.user.id);
          setFreeQuizUsed(true);
        } catch (e) {
          console.error('Error updating free_quiz_used:', e);
        }
      }
    }
  };

  const access = canTakeQuiz(effectiveTier, freeQuizUsed);

  if (loading) return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', background: 'var(--ios-bg)' }}>
      <RefreshCw className="animate-spin" size={32} color="var(--ios-olive)" />
    </div>
  );

  if (!quiz || questions.length === 0) {
    return (
      <div style={{
        minHeight: '100vh',
        background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 50%, #1F3A2E 100%)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '2rem 1.5rem',
        fontFamily: "'Inter', sans-serif"
      }}>
        <div style={{
          background: 'rgba(255, 255, 255, 0.98)',
          borderRadius: '24px',
          padding: '3rem 2.25rem',
          maxWidth: '460px',
          width: '100%',
          textAlign: 'center',
          boxShadow: '0 20px 40px rgba(0,0,0,0.3)',
        }}>
          <div style={{
            width: '60px', height: '60px', borderRadius: '50%',
            background: 'var(--c-tint-green, #f0fdf4)', display: 'flex',
            alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.5rem',
            color: 'var(--c-green, #16a34a)'
          }}>
            <PlayCircle size={32} />
          </div>
          <h3 style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--c-ink-1, #0f172a)', marginBottom: '0.75rem' }}>
            Explore All Mock Tests
          </h3>
          <p style={{ color: 'var(--c-ink-4, #64748b)', fontSize: '0.95rem', marginBottom: '2rem', lineHeight: 1.5 }}>
            This specific mock test is currently being updated. You can access hundreds of full-length mock tests and sectional practice sets in the Quiz Center.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <button
              onClick={() => navigate('/quiz-center')}
              style={{
                background: '#466931',
                color: '#ffffff',
                border: 'none',
                borderRadius: '999px',
                padding: '0.85rem 2rem',
                fontSize: '0.95rem',
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.5rem',
                cursor: 'pointer'
              }}
            >
              <PlayCircle size={16} /> Open Quiz Center
            </button>
            <button
              onClick={() => navigate('/learning-center')}
              style={{
                background: 'none',
                border: 'none',
                color: 'var(--c-ink-4, #64748b)',
                fontSize: '0.85rem',
                fontWeight: 600,
                marginTop: '0.5rem',
                cursor: 'pointer'
              }}
            >
              Back to Learning Center
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!access.allowed) {
    return (
      <div style={{
        minHeight: '100vh',
        background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 50%, #1F3A2E 100%)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '2rem 1.5rem',
        fontFamily: "'Inter', sans-serif"
      }}>
        <div style={{
          background: 'rgba(255, 255, 255, 0.98)',
          borderRadius: '24px',
          padding: '3rem 2.25rem',
          maxWidth: '460px',
          width: '100%',
          textAlign: 'center',
          boxShadow: '0 20px 40px rgba(0,0,0,0.3)',
        }}>
          <div style={{
            width: '60px', height: '60px', borderRadius: '50%',
            background: 'rgba(239, 68, 68, 0.08)', display: 'flex',
            alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.5rem'
          }}>
            <Lock size={30} color="#ef4444" />
          </div>
          <h3 style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--c-ink-1, #0f172a)', marginBottom: '0.75rem' }}>
            Mock Test Locked
          </h3>
          <p style={{ color: 'var(--c-ink-4, #64748b)', fontSize: '0.95rem', marginBottom: '2rem', lineHeight: 1.5 }}>
            {access.reason || "You have already used your 1 free mock test. Upgrade to access all exams, practice resources, and unlimited mock tests."}
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <button onClick={() => navigate('/subscribe')} className="btn-primary ios-pill" style={{
              border: 'none', padding: '0.85rem 2rem', fontSize: '0.95rem',
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem',
              color: 'white', cursor: 'pointer'
            }}>
              <Crown size={16} /> View Upgrade Options
            </button>
            <button 
              onClick={() => navigate('/learning-center')} 
              style={{
                background: 'none', border: 'none', color: 'var(--c-ink-4, #64748b)', fontSize: '0.85rem', fontWeight: 600,
                marginTop: '0.5rem', cursor: 'pointer'
              }}
            >
              Back to Learning Center
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Quizzes with no playable questions yet are listed on purpose (so the content team can see and fix
  // them); opening one must not start an empty session (0/0 scores, NaN percentages).
  if (quizPhase === 'setup' && questions.length === 0 && !savedQuiz) {
    return (
      <div style={{ minHeight: '100vh', background: 'var(--ios-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '2rem 1.5rem' }}>
        <div style={{ background: 'var(--c-bg-0, #fff)', borderRadius: '24px', padding: '2.5rem 2rem', maxWidth: '440px', width: '100%', textAlign: 'center', boxShadow: '0 12px 32px rgba(0,0,0,0.12)' }}>
          <h3 style={{ fontSize: '1.3rem', fontWeight: 800, color: 'var(--c-ink-1, #0f172a)', marginBottom: '0.75rem' }}>{quiz.title}</h3>
          <p style={{ color: 'var(--c-ink-4, #64748b)', fontSize: '0.95rem', marginBottom: '1.75rem', lineHeight: 1.5 }}>
            This mock test is being prepared. Its questions are still being reviewed, so it can't be attempted yet. Please check back soon.
          </p>
          <button onClick={() => navigate('/learning-center')} className="btn-primary ios-pill" style={{ border: 'none', padding: '0.85rem 2rem', fontSize: '0.95rem', color: 'white', cursor: 'pointer' }}>
            Back to Learning Center
          </button>
        </div>
      </div>
    );
  }

  const handleExit = () => {
    if (location.state?.from) {
      navigate(location.state.from);
    } else if (window.history?.state && typeof window.history.state.idx === 'number' && window.history.state.idx > 0) {
      navigate(-1);
    } else {
      navigate('/quiz-center');
    }
  };

  // Render view phase
  return (
    <div style={{ minHeight: '100vh', background: 'var(--ios-bg)', paddingBottom: '4rem' }}>
      {quizPhase === 'setup' && (
        <QuizSetup
          quizTitle={quiz.title}
          totalQuestions={questions.length}
          onStartQuiz={handleStartQuiz}
          savedQuiz={savedQuiz}
          onResumeSavedQuiz={handleResumeSavedQuiz}
          onDiscardSavedQuiz={handleDiscardSavedQuiz}
          onExitToMenu={handleExit}
          userAttempts={userAttempts}
          loadingAttempts={loadingAttempts}
          onViewAttemptDetails={handleViewAttemptDetails}
        />
      )}

      {quizPhase === 'active' && activeQuiz && (
        <QuizView
          state={activeQuiz}
          onUpdateAnswer={handleUpdateAnswer}
          onToggleBookmark={handleToggleBookmark}
          onFinishQuiz={handleFinishQuiz}
          onExitToMenu={handleExit}
        />
      )}

      {quizPhase === 'results' && activeQuiz && (
        <QuizResults
          state={activeQuiz}
          onRestart={() => {
            setQuizPhase('setup');
            setActiveQuiz(null);
            setSavedQuiz(null);
          }}
          onExit={handleExit}
        />
      )}
    </div>
  );
};

export default InteractiveQuiz;
