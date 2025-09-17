class ResumeManager {
    constructor() {
        // Initialize modal elements
        this.workModal = document.getElementById('workModal');
        this.educationModal = document.getElementById('educationModal');
        this.modalContents = document.querySelectorAll('.resume-modal-content');

        // Initialize card elements
        this.workCards = document.querySelectorAll('[position-id]');
        this.educationCards = document.querySelectorAll('[education-id]');

        // Track state
        this.activeCard = null;
        this.isModalOpen = false;
        this.lastFocusedElement = null;

        this.initialize();
    }

    initialize() {
        this.setupCardListeners();
        this.setupModalControls();
        this.setupKeyboardNavigation();
        this.setupAnimations();
    }

    setupCardListeners() {
        // Work experience card listeners
        this.workCards.forEach(card => {
            card.addEventListener('click', (e) => {
                if (!e.target.closest('.expand-details-btn')) return;
                const positionId = card.getAttribute('position-id');
                this.lastFocusedElement = e.target;
                this.openWorkModal(positionId);
            });
        });

        // Education card listeners
        this.educationCards.forEach(card => {
            card.addEventListener('click', (e) => {
                if (!e.target.closest('.expand-details-btn')) return;
                const educationId = card.getAttribute('education-id');
                this.lastFocusedElement = e.target;
                this.openEducationModal(educationId);
            });
        });
    }

    setupModalControls() {
        // Setup close buttons
        const closeButtons = document.querySelectorAll('.close-modal-btn');
        closeButtons.forEach(button => {
            button.addEventListener('click', () => this.closeActiveModal());
        });

        // Close on backdrop click
        [this.workModal, this.educationModal].forEach(modal => {
            if (!modal) return;
            modal.addEventListener('click', (e) => {
                if (e.target === modal) this.closeActiveModal();
            });
        });

        // Close on escape key
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && this.isModalOpen) {
                this.closeActiveModal();
            }
        });
    }

    setupKeyboardNavigation() {
        this.modalContents.forEach(content => {
            const focusableElements = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

            content.addEventListener('keydown', (e) => {
                if (e.key === 'Tab') {
                    const focusable = content.querySelectorAll(focusableElements);
                    const firstFocusable = focusable[0];
                    const lastFocusable = focusable[focusable.length - 1];

                    if (e.shiftKey && document.activeElement === firstFocusable) {
                        e.preventDefault();
                        lastFocusable.focus();
                    } else if (!e.shiftKey && document.activeElement === lastFocusable) {
                        e.preventDefault();
                        firstFocusable.focus();
                    }
                }
            });
        });
    }

    async openWorkModal(positionId) {
        try {
            const response = await fetch(`/api/positions/${positionId}/`);
            if (!response.ok) throw new Error('Failed to fetch position data');

            const data = await response.json();
            this.updateWorkModalContent(data);
            this.showModal(this.workModal);
        } catch (error) {
            console.error('Error fetching position details:', error);
            this.showError('Failed to load position details');
        }
    }

    async openEducationModal(educationId) {
        try {
            const response = await fetch(`/api/education/${educationId}/`);
            if (!response.ok) throw new Error('Failed to fetch education data');

            const data = await response.json();
            this.updateEducationModalContent(data);
            this.showModal(this.educationModal);
        } catch (error) {
            console.error('Error fetching education details:', error);
            this.showError('Failed to load education details');
        }
    }

    updateWorkModalContent(data) {
        const elements = {
            'modalPeriod': data.period,
            'modalTitle': data.title,
            'modalCompany': data.company,
            'modalLocation': data.location,
            'modalTeamSize': data.team_size,
            'modalDepartment': data.department,
            'modalLocationType': data.location_type
        };

        // Update basic information
        Object.entries(elements).forEach(([id, value]) => {
            const element = document.getElementById(id);
            if (element) element.textContent = value;
        });

        // Update responsibilities
        if (data.responsibilities) {
            const responsibilitiesContainer = document.getElementById('modalResponsibilities');
            responsibilitiesContainer.innerHTML = this.createListHTML(data.responsibilities);
        }

        // Update achievements
        if (data.achievements) {
            const achievementsContainer = document.getElementById('modalAchievements');
            achievementsContainer.innerHTML = this.createListHTML(data.achievements);
        }

        // Update skills
        if (data.skills) {
            const skillsContainer = document.getElementById('modalSkills');
            skillsContainer.innerHTML = data.skills
                .map(skill => `<span class="resume-skill">${skill.name}</span>`)
                .join('');
        }

        // Update projects
        if (data.projects) {
            const projectsContainer = document.getElementById('modalProjects');
            projectsContainer.innerHTML = data.projects
                .map(project => this.createProjectCard(project))
                .join('');
        }
    }

    updateEducationModalContent(data) {
        const elements = {
            'modalPeriod': data.period,
            'modalDegree': data.degree,
            'modalInstitution': data.institution,
            'modalLocation': data.location,
            'modalSpecialization': data.specialization
        };

        // Update basic information
        Object.entries(elements).forEach(([id, value]) => {
            const element = document.getElementById(id);
            if (element) element.textContent = value;
        });

        // Update skills alignment
        if (data.skills_alignment) {
            const alignmentContainer = document.getElementById('modalSkillsAlignment');
            alignmentContainer.innerHTML = this.createListHTML(data.skills_alignment);
        }

        // Update career application
        if (data.career_application) {
            const applicationContainer = document.getElementById('modalCareerApplication');
            applicationContainer.textContent = data.career_application;
        }

        // Update projects
        if (data.projects) {
            const projectsContainer = document.getElementById('modalProjects');
            projectsContainer.innerHTML = data.projects
                .map(project => this.createProjectCard(project))
                .join('');
        }

        // Update certifications
        if (data.certifications) {
            const certificationsContainer = document.getElementById('modalCertifications');
            certificationsContainer.innerHTML = data.certifications
                .map(cert => `<span class="resume-skill">${cert.name}</span>`)
                .join('');
        }
    }

    createListHTML(items) {
        return items
            .map(item => `
                <div class="flex items-start gap-2 mb-2">
                    <span class="text-[#5A7A8C]">•</span>
                    <span class="text-[#2F3F4A]">${item}</span>
                </div>
            `)
            .join('');
    }

    createProjectCard(project) {
        return `
            <div class="bg-gray-50 rounded-lg p-4 mb-4">
                <h4 class="font-medium mb-2">${project.name}</h4>
                <p class="text-[#2F3F4A]">${project.description}</p>
            </div>
        `;
    }

    showModal(modal) {
        if (!modal) return;

        modal.classList.add('active');
        modal.setAttribute('aria-hidden', 'false');
        document.body.style.overflow = 'hidden';
        this.isModalOpen = true;

        // Focus management
        const closeButton = modal.querySelector('.close-modal-btn');
        if (closeButton) closeButton.focus();

        // Trigger animations
        this.animateModalContent(modal);
    }

    closeActiveModal() {
        const activeModal = this.workModal?.classList.contains('active')
            ? this.workModal
            : this.educationModal;

        if (activeModal) {
            activeModal.classList.remove('active');
            activeModal.setAttribute('aria-hidden', 'true');
            document.body.style.overflow = '';
            this.isModalOpen = false;

            // Return focus to trigger element
            if (this.lastFocusedElement) {
                this.lastFocusedElement.focus();
                this.lastFocusedElement = null;
            }
        }
    }

    animateModalContent(modal) {
        const animatedElements = modal.querySelectorAll('.fade-in');
        animatedElements.forEach((el, index) => {
            setTimeout(() => {
                el.classList.add('visible');
            }, index * 100);
        });
    }

    showError(message) {
        const toast = document.createElement('div');
        toast.className = 'error-toast';
        toast.textContent = message;
        document.body.appendChild(toast);

        setTimeout(() => {
            toast.classList.add('hide');
            setTimeout(() => toast.remove(), 300);
        }, 3000);
    }

    setupAnimations() {
        if ('IntersectionObserver' in window) {
            const observer = new IntersectionObserver(
                (entries) => {
                    entries.forEach(entry => {
                        if (entry.isIntersecting) {
                            entry.target.classList.add('visible');
                        }
                    });
                },
                { threshold: 0.1 }
            );

            document.querySelectorAll('.resume-card').forEach(card => {
                card.classList.add('fade-in');
                observer.observe(card);
            });
        }
    }
}

// Initialize when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    new ResumeManager();
});